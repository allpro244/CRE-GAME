// PARKS LAID OUT BY A LANDSCAPE GARDENER, NOT A RULER.
//
// The generator walks every ordinary park the same way: a promenade round the
// edge and four dead-straight walks from the corners to the middle, with an
// oval pond set off-centre. Seen from above, every green in town was the same
// envelope: an X on a card with a blue egg on it (the owner: "the parks look
// like AI slop").
//
// Real city parks are laid out for walking: the promenade stays, but the
// cross walks come in at the gates and sweep to the middle on easy curves
// (desire lines, softened by a gardener), a second walk swings round the
// pond's shore, and the pond itself has a shoreline, not an outline: bays, a
// spit, a narrow end. This rewrites the drawing of each ordinary park (paths,
// pond, the benches and trees that go with them) in the display copy of the
// city's context. Looks only: the generator's own output, which the engine
// reads, is never touched, and nothing here draws from the city's random
// streams (a hash of where the park stands seeds it).

type P2 = [number, number];
type FC = GeoJSON.FeatureCollection;
type F = GeoJSON.Feature;

const memo = new WeakMap<object, FC>();

/** The context as the map draws it: the ordinary parks re-walked. Memoised per context. */
export function dressedContext<T>(ctx: T): T {
  if (!ctx || typeof ctx !== "object" || !Array.isArray((ctx as unknown as FC).features)) return ctx;
  const hit = memo.get(ctx as unknown as object);
  if (hit) return hit as unknown as T;
  let out: FC;
  try { out = rewalk(ctx as unknown as FC); } catch { out = ctx as unknown as FC; }
  memo.set(ctx as unknown as object, out);
  return out as unknown as T;
}

function inRing(x: number, y: number, r: P2[]): boolean {
  let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-15) + xi) ins = !ins;
  }
  return ins;
}
function segD(x: number, y: number, a: P2, b: P2): number {
  const vx = b[0] - a[0], vy = b[1] - a[1], l = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / l));
  return Math.hypot(a[0] + vx * t - x, a[1] + vy * t - y);
}
function ringD(x: number, y: number, r: P2[]): number {
  let d = Infinity;
  for (let i = 0; i < r.length; i++) d = Math.min(d, segD(x, y, r[i], r[(i + 1) % r.length]));
  return d;
}
function lineD(x: number, y: number, l: P2[]): number {
  let d = Infinity;
  for (let i = 0; i + 1 < l.length; i++) d = Math.min(d, segD(x, y, l[i], l[i + 1]));
  return d;
}
function area(r: P2[]): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; a += x1 * y2 - x2 * y1; }
  return a / 2;
}
function centroid(r: P2[]): P2 {
  let a2 = 0, cx = 0, cy = 0;
  for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; const c = x1 * y2 - x2 * y1; a2 += c; cx += (x1 + x2) * c; cy += (y1 + y2) * c; }
  if (Math.abs(a2) < 1e-9) { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; }
  return [cx / (3 * a2), cy / (3 * a2)];
}

function rewalk(ctx: FC): FC {
  const feats = ctx.features as F[];
  const parks = feats.filter((f) => f.properties?.kind === "park" && f.geometry?.type === "Polygon" && (f.properties?.flavour ?? "park") === "park");
  if (!parks.length) return ctx;
  // a local metric frame round the first park (equirectangular is exact enough across a town)
  const c0 = (parks[0].geometry as GeoJSON.Polygon).coordinates[0][0] as P2;
  const kx = 111320 * Math.cos((c0[1] * Math.PI) / 180), ky = 111320;
  const toM = (p: P2): P2 => [(p[0] - c0[0]) * kx, (p[1] - c0[1]) * ky];
  const toLL = (p: P2): P2 => [p[0] / kx + c0[0], p[1] / ky + c0[1]];

  const drop = new Set<F>();
  const add: F[] = [];
  const pondSwap = new Map<F, F>();
  const paths = feats.filter((f) => f.properties?.kind === "parkpath" && f.geometry?.type === "LineString");
  const ponds = feats.filter((f) => f.properties?.kind === "pond" && f.geometry?.type === "Polygon");
  const trees = feats.filter((f) => f.properties?.kind === "tree" && f.geometry?.type === "Point");
  const benches = feats.filter((f) => f.properties?.kind === "bench" && f.geometry?.type === "Point");

  for (const pf of parks) {
    let ring = ((pf.geometry as GeoJSON.Polygon).coordinates[0] as P2[]).slice(0, -1).map(toM);
    if (ring.length < 3) continue;
    if (area(ring) < 0) ring = ring.slice().reverse();
    const A = area(ring);
    if (A < 1500) continue;
    const C = centroid(ring);
    // a seed from where the park stands: the same park walks the same way every time
    let s = (Math.abs(Math.round(C[0] * 7.3) * 73856093 ^ Math.round(C[1] * 3.1) * 19349663) % 2147483646) + 1;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;

    // the walks already in it: the promenade (keep) and the straight cross walks (redrawn)
    const mine = paths.filter((f) => {
      const l = (f.geometry as GeoJSON.LineString).coordinates.map((q) => toM(q as P2));
      return l.every(([x, y]) => inRing(x, y, ring) || ringD(x, y, ring) < 2);
    });
    const promenade: P2[][] = [];
    for (const f of mine) {
      const l = (f.geometry as GeoJSON.LineString).coordinates.map((q) => toM(q as P2));
      // a walk that keeps to the edge is the promenade; anything that strikes in across the lawn is a cross walk
      let far = 0, n = 0;
      for (let i = 0; i + 1 < l.length; i++) for (let k = 0; k <= 4; k++) {
        const x = l[i][0] + (l[i + 1][0] - l[i][0]) * k / 4, y = l[i][1] + (l[i + 1][1] - l[i][1]) * k / 4;
        n++; if (ringD(x, y, ring) > 13) far++;
      }
      if (far > n * 0.25) drop.add(f); else promenade.push(l);
    }
    if (!promenade.length) continue;   // a park with no promenade is not one this pass understands

    // THE POND, given a shoreline: the same water in the same place, its edge
    // worked into a bay or two and a narrow end, smoothed as a bank is
    const myPonds: { ring: P2[]; c: P2; f: F }[] = [];
    for (const pd of ponds) {
      const r = ((pd.geometry as GeoJSON.Polygon).coordinates[0] as P2[]).slice(0, -1).map(toM);
      const pc = centroid(r);
      if (!inRing(pc[0], pc[1], ring)) continue;
      const N = 72, ph = [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28, rnd() * 6.28];
      const nr: P2[] = [];
      for (let k = 0; k < N; k++) {
        const a = (k / N) * Math.PI * 2;
        // the old edge's radius along this bearing
        let R0 = 0;
        for (let i = 0; i < r.length; i++) {
          const p = r[i], q = r[(i + 1) % r.length];
          const ex = q[0] - p[0], ey = q[1] - p[1], dx = Math.cos(a), dy = Math.sin(a);
          const den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((p[0] - pc[0]) * ey - (p[1] - pc[1]) * ex) / den;
          const u = ((p[0] - pc[0]) * dy - (p[1] - pc[1]) * dx) / den;
          if (t > 0 && u >= 0 && u <= 1) R0 = Math.max(R0, t);
        }
        if (!R0) continue;
        // a bay, a spit, a long narrow end; within the old water's reach so the willows stay on the bank
        const w = 0.13 * Math.sin(2 * a + ph[0]) + 0.08 * Math.sin(3 * a + ph[1]) + 0.05 * Math.sin(5 * a + ph[2]) + 0.025 * Math.sin(9 * a + ph[3]);
        const Rk = R0 * Math.min(1.04, 0.9 + w);
        nr.push([pc[0] + Math.cos(a) * Rk, pc[1] + Math.sin(a) * Rk]);
      }
      if (nr.length < 12) continue;
      // smooth twice, as water rounds off a bank
      let sm = nr;
      for (let it = 0; it < 2; it++) sm = sm.map((p, i) => { const a = sm[(i - 1 + sm.length) % sm.length], b = sm[(i + 1) % sm.length]; return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4] as P2; });
      if (sm.some(([x, y]) => !inRing(x, y, ring) || ringD(x, y, ring) < 8)) sm = r;   // never onto the promenade
      myPonds.push({ ring: sm, c: pc, f: pd });
      if (sm !== r) pondSwap.set(pd, { ...pd, geometry: { type: "Polygon", coordinates: [[...sm.map(toLL), toLL(sm[0])]] } });
    }
    const wet = (x: number, y: number, pad: number) => myPonds.some((p) => inRing(x, y, p.ring) || ringD(x, y, p.ring) < pad);

    // THE GATES: where the cross walks leave the promenade, opposite the
    // middles of the park's longest sides (the streets people come from)
    const prom = promenade.flat();
    const sides = ring.map((p, i) => { const q = ring[(i + 1) % ring.length]; return { m: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as P2, L: Math.hypot(q[0] - p[0], q[1] - p[1]) }; })
      .sort((a, b) => b.L - a.L);
    const nG = A > 16000 ? 4 : A > 5000 ? 3 : 2;
    const gates: P2[] = [];
    for (const sd of sides) {
      if (gates.length >= nG) break;
      if (sd.L < 25) continue;
      // the promenade point nearest the side's middle, slid along a little so no two parks match
      let best: P2 | null = null, bd = Infinity;
      for (let i = 0; i + 1 < prom.length; i++) {
        const a = prom[i], b = prom[i + 1];
        const vx = b[0] - a[0], vy = b[1] - a[1], l = vx * vx + vy * vy || 1;
        const t = Math.max(0, Math.min(1, ((sd.m[0] - a[0]) * vx + (sd.m[1] - a[1]) * vy) / l));
        const q: P2 = [a[0] + vx * t, a[1] + vy * t], d = Math.hypot(q[0] - sd.m[0], q[1] - sd.m[1]);
        if (d < bd) { bd = d; best = q; }
      }
      if (!best || bd > 20) continue;
      if (gates.some((g) => Math.hypot(g[0] - best![0], g[1] - best![1]) < 30)) continue;
      if (wet(best[0], best[1], 3)) continue;
      gates.push(best);
    }
    if (gates.length < 2) { drop.forEach((f) => mine.includes(f) && drop.delete(f)); continue; }

    // THE HUB: the paved round in the middle (the renderer stands the
    // fountain or the column on it), unless the pond has the middle
    let hub: P2 = C;
    if (wet(C[0], C[1], 9)) {
      // the round moves to the dry side of the lawn
      let best = C, bd = -1;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2, d = Math.sqrt(A) * 0.18;
        const q: P2 = [C[0] + Math.cos(a) * d, C[1] + Math.sin(a) * d];
        if (!inRing(q[0], q[1], ring) || wet(q[0], q[1], 9)) continue;
        const dd = Math.min(...myPonds.map((p) => ringD(q[0], q[1], p.ring)));
        if (dd > bd) { bd = dd; best = q; }
      }
      hub = best;
    }

    // A WALK ON AN EASY CURVE: out of the gate square to the promenade, then
    // sweeping to where it is going. A cubic with its handles turned off the
    // chord, one way or the other; tried a few ways until it keeps dry.
    const newWalks: P2[][] = [];
    const curve = (a: P2, b: P2, inA: P2 | null): P2[] | null => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 6) return [a, b];
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, nx = -uy, ny = ux;
      for (let tr = 0; tr < 6; tr++) {
        const bend = (rnd() < 0.5 ? -1 : 1) * (0.12 + rnd() * 0.22) * (tr < 4 ? 1 : 0.4);
        const t1 = inA ?? [ux, uy];
        const h1: P2 = [a[0] + t1[0] * L * 0.35 + nx * bend * L * 0.5, a[1] + t1[1] * L * 0.35 + ny * bend * L * 0.5];
        const h2: P2 = [b[0] - ux * L * 0.3 - nx * bend * L * 0.35, b[1] - uy * L * 0.3 - ny * bend * L * 0.35];
        const n = Math.max(4, Math.ceil(L / 3));
        const pts: P2[] = [];
        let ok = true;
        for (let k = 0; k <= n; k++) {
          const t = k / n, u = 1 - t;
          const x = u * u * u * a[0] + 3 * u * u * t * h1[0] + 3 * u * t * t * h2[0] + t * t * t * b[0];
          const y = u * u * u * a[1] + 3 * u * u * t * h1[1] + 3 * u * t * t * h2[1] + t * t * t * b[1];
          if (k > 0 && k < n && (!inRing(x, y, ring) || ringD(x, y, ring) < 5 || wet(x, y, 2.5))) { ok = false; break; }
          pts.push([x, y]);
        }
        if (ok) return pts;
      }
      return null;
    };
    const inward = (g: P2): P2 => { const dx = hub[0] - g[0], dy = hub[1] - g[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };

    // round the pond: a shore walk a few metres back from the water, where it keeps to dry lawn
    const shore: P2[][] = [];
    for (const pd of myPonds) {
      const off = 5.5, run: P2[] = [];
      for (let k = 0; k <= pd.ring.length; k++) {
        const p = pd.ring[k % pd.ring.length];
        const dx = p[0] - pd.c[0], dy = p[1] - pd.c[1], l = Math.hypot(dx, dy) || 1;
        const q: P2 = [p[0] + (dx / l) * off, p[1] + (dy / l) * off];
        if (inRing(q[0], q[1], ring) && ringD(q[0], q[1], ring) > 6) run.push(q);
        else { if (run.length > 4) shore.push(run.slice()); run.length = 0; }
      }
      if (run.length > 4) shore.push(run);
    }
    newWalks.push(...shore);
    const shoreNear = (g: P2): P2 | null => {
      let best: P2 | null = null, bd = Infinity;
      for (const l of shore) for (const q of l) { const d = Math.hypot(q[0] - g[0], q[1] - g[1]); if (d < bd) { bd = d; best = q; } }
      return best;
    };
    for (const g of gates) {
      // the gate nearest the water goes down to the shore walk; the rest to the hub
      let w = curve(g, hub, inward(g));
      const sh = shoreNear(g);
      if (sh && (!w || (Math.hypot(sh[0] - g[0], sh[1] - g[1]) < Math.hypot(hub[0] - g[0], hub[1] - g[1]) * 0.6))) w = curve(g, sh, inward(g)) ?? w;
      if (w) newWalks.push(w);
    }
    // the shore walk joined to the round
    if (shore.length) {
      const sh = shoreNear(hub);
      if (sh) { const w = curve(hub, sh, null); if (w) newWalks.push(w); }
    }
    // a big common gets a loop walk too: a ring of lawn path between the round and the promenade
    if (A > 20000 && !myPonds.length) {
      const R = Math.sqrt(A / Math.PI) * 0.45, loop: P2[] = [];
      const ph = rnd() * 6.28;
      for (let k = 0; k <= 48; k++) {
        const a = (k / 48) * Math.PI * 2;
        const rr = R * (1 + 0.12 * Math.sin(2 * a + ph) + 0.06 * Math.sin(3 * a + ph * 1.7));
        const q: P2 = [hub[0] + Math.cos(a) * rr, hub[1] + Math.sin(a) * rr];
        if (inRing(q[0], q[1], ring) && ringD(q[0], q[1], ring) > 8) loop.push(q);
        else { if (loop.length > 4) newWalks.push(loop.slice()); loop.length = 0; }
      }
      if (loop.length > 4) newWalks.push(loop);
    }
    if (newWalks.length < 2) { for (const f of mine) drop.delete(f); continue; }
    for (const w of newWalks) add.push({ type: "Feature", geometry: { type: "LineString", coordinates: w.map(toLL) }, properties: { kind: "parkpath" } });

    // what stood on the old walks and what stands on the new ones
    const allWalks = [...promenade, ...newWalks];
    const onWalk = (x: number, y: number, d: number) => allWalks.some((l) => lineD(x, y, l) < d);
    for (const t of trees) {
      const [x, y] = toM((t.geometry as GeoJSON.Point).coordinates as P2);
      if (!inRing(x, y, ring)) continue;
      if (onWalk(x, y, 2.6) || myPonds.some((p) => inRing(x, y, p.ring)) || Math.hypot(x - hub[0], y - hub[1]) < 12) drop.add(t);
    }
    // the benches of the old cross walks go; the new walks get theirs, on alternate sides, facing the path
    for (const b of benches) {
      const [x, y] = toM((b.geometry as GeoJSON.Point).coordinates as P2);
      if (!inRing(x, y, ring)) continue;
      const dp = Math.min(...promenade.map((l) => lineD(x, y, l)));
      if (dp > 3.5) drop.add(b);
    }
    for (const w of newWalks) {
      let acc = 6 + rnd() * 10;
      for (let i = 0; i + 1 < w.length; i++) {
        const a = w[i], b = w[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        acc -= L;
        if (acc > 0) continue;
        acc = 24 + rnd() * 16;
        const nx = -(b[1] - a[1]) / (L || 1), ny = (b[0] - a[0]) / (L || 1);
        const side = rnd() < 0.5 ? 1 : -1;
        const p: P2 = [a[0] + nx * side * 2.6, a[1] + ny * side * 2.6];
        if (wet(p[0], p[1], 1) || !inRing(p[0], p[1], ring) || allWalks.some((l) => l !== w && lineD(p[0], p[1], l) < 2.4)) continue;
        // a bench faces its local +Y, the left of the way the walk runs: on the left-hand verge it turns round
        const ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + (side > 0 ? 180 : 0);
        add.push({ type: "Feature", geometry: { type: "Point", coordinates: toLL(p) }, properties: { kind: "bench", rot: +ang.toFixed(1) } });
      }
    }
  }
  if (!drop.size && !add.length && !pondSwap.size) return ctx;
  const kept = feats.filter((f) => !drop.has(f)).map((f) => pondSwap.get(f) ?? f);
  return { ...ctx, features: [...kept, ...add] };
}
