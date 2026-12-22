//! SPLIT GLASS TOWER, after Pennzoil Place, Houston (Johnson/Burgee): four slender dark glass shafts split apart. The
//! outside is dark glass with pale metal lines in groups of three; every face inside a split is warm bronze. Each shaft
//! ends in a steep winter garden whose ribs are the wall lines folded over the edge: planted terraces under clear glass
//! at the eaves, frosted glass above, bronze louvres and a ridge rail at the top. Glass halls fill the splits at the street.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Info, Lot};

const FL: f64 = 3.55;
/// depth and floors of a sky lobby, setback of the street lobby
const PIN: f64 = 2.0;
const PF: f64 = 2.0;
/// far level: along its side walls the garden drops this deep, over this width
const DEEP: f64 = 1.6;
const EDGE: f64 = 1.2;
const LOB: f64 = 2.5;
/// the sides S E N W: direction, outward; and the corners SW SE NE NW
const SIDE: [(V2, V2); 4] = [([1.0, 0.0], [0.0, -1.0]), ([0.0, 1.0], [1.0, 0.0]), ([-1.0, 0.0], [0.0, 1.0]), ([0.0, -1.0], [-1.0, 0.0])];
const SGN: [V2; 4] = [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]];
/// the side number of a corner cut at 45 degrees
const CUT: usize = 4;
const LEAF: [&str; 3] = ["Leaf", "Leaf", "Leaf2"];

/// a stretch of a shaft's outline: its side (or CUT), from, to
type Seg = (usize, V2, V2);

fn count(x: f64) -> i64 { round_even(x) as i64 }
fn len(a: V2, b: V2) -> f64 { (b[0] - a[0]).hypot(b[1] - a[1]) }
fn dir(a: V2, b: V2) -> (f64, V2, V2) { let l = len(a, b); let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; (l, d, [d[1], -d[0]]) }
/// u along, e out
fn go(p: V2, d: V2, u: f64, o: V2, e: f64) -> V2 { [p[0] + d[0] * u + o[0] * e, p[1] + d[1] * u + o[1] * e] }
/// the part of the line p + t d inside a convex ring
fn clip(ring: &[V2], p: V2, d: V2) -> Option<(f64, f64)> {
    let (mut t0, mut t1) = (-1e9f64, 1e9f64);
    for i in 0..ring.len() {
        let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
        let (nx, ny) = (b[1] - a[1], -(b[0] - a[0]));
        let (den, num) = (nx * d[0] + ny * d[1], nx * (a[0] - p[0]) + ny * (a[1] - p[1]));
        if den.abs() < 1e-9 { if num < -1e-6 { return None } }
        else if den > 0.0 { t1 = t1.min(num / den) }
        else { t0 = t0.max(num / den) }
    }
    if t1 - t0 > 0.3 { Some((t0, t1)) } else { None }
}
/// the part of a convex ring where f >= 0
fn half(ring: &[V2], f: impl Fn(V2) -> f64) -> Vec<V2> {
    let mut r: Vec<V2> = vec![];
    let mut put = |p: V2| if r.last().is_none_or(|q| len(*q, p) > 1e-3) { r.push(p) };
    for i in 0..ring.len() {
        let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
        let (fa, fb) = (f(a), f(b));
        if fa >= 0.0 { put(a) }
        if (fa > 0.0) != (fb > 0.0) && (fa - fb).abs() > 1e-9 { put(lerp2(a, b, fa / (fa - fb))) }
    }
    if r.len() > 1 && len(r[0], r[r.len() - 1]) < 1e-3 { r.pop(); }
    if r.len() > 2 { r } else { vec![] }
}
/// a ring grown by k with true mitres
fn offs(ring: &[V2], k: f64) -> Vec<V2> {
    let e = edges(ring);
    (0..e.len()).map(|i| {
        let (p, q) = (&e[(i + e.len() - 1) % e.len()], &e[i]);
        let c = 1.0 + p.o[0] * q.o[0] + p.o[1] * q.o[1];
        [q.a[0] + (p.o[0] + q.o[0]) * k / c, q.a[1] + (p.o[1] + q.o[1]) * k / c]
    }).collect()
}

/// One shaft. `out`: which of its sides S E N W are lot edges, the others look into a split. `fall`: the side its roof drops to.
struct Slab {
    out: [bool; 4], w: f64, d: f64, fall: usize, c: [V2; 4], cut: [bool; 4],
    /// how much a cut corner takes off, in the shaft and at the spreading mouth
    c0: f64, cb: f64,
    run: f64, t: f64, rise: f64, peak: f64, low: f64, m: f64, nr: V3,
    /// the sky lobbies, and the stretches of wall between them (None: up to the roof)
    pins: Vec<f64>, zs: Vec<(f64, Option<f64>)>,
    full: Vec<Seg>, flare: Vec<Seg>, ring: Vec<V2>,
}
impl Slab {
    fn new(g: &Tower, r: [f64; 4], kinds: &str, peak: f64, fall: usize, pitch: f64) -> Slab {
        let [x0, y0, x1, y1] = r;
        let k: Vec<bool> = kinds.chars().map(|c| c == 'o').collect();
        let out = [k[0], k[1], k[2], k[3]];
        let (w, d) = (x1 - x0, y1 - y0);
        let c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
        let run = if fall % 2 == 0 { d } else { w };
        // (on a deep low lot the roof is flatter than the script's, so that two floors of wall stay over the mouths of the splits)
        let pitch = pitch.min((peak - g.zf - 2.0 * FL) / run);
        let low = peak - run * pitch;
        let o = SIDE[fall].1;
        Slab {
            out, w, d, fall, c, cut: std::array::from_fn(|i| out[(i + 3) % 4] != out[i]),
            c0: 1.7f64.min(0.14 * w.min(d) + 0.25), cb: 5.4f64.min(0.34 * w.min(d)),
            run, t: pitch, rise: run * pitch, peak, low, m: c.iter().map(|q| o[0] * q[0] + o[1] * q[1]).fold(f64::MIN, f64::max),
            nr: norm([o[0] * pitch, o[1] * pitch, 1.0]),
            pins: g.pins.iter().copied().filter(|z| *z < low - 6.0 * FL).collect(), zs: vec![], full: vec![], flare: vec![], ring: vec![],
        }
    }
    /// distance in from the eaves, and the height of the roof there
    fn e(&self, p: V2) -> f64 { let o = SIDE[self.fall].1; self.m - (o[0] * p[0] + o[1] * p[1]) }
    fn roof(&self, p: V2) -> f64 { self.low + self.e(p) * self.t }
    /// a point of the roof, h above it
    fn at(&self, p: V2, h: f64) -> V3 { add(at(p, self.roof(p)), mul(self.nr, h)) }
    /// the outline with its cut corners c deep; `inn` pushes the lot edges in, `ic` the cuts
    fn outline(&self, c: f64, inn: f64, ic: f64) -> Vec<Seg> {
        let ins: [f64; 4] = std::array::from_fn(|i| if self.out[i] { inn } else { 0.0 });
        let p: Vec<Vec<V2>> = (0..4).map(|i| {
            let ([sx, sy], [cx, cy], a) = (SGN[i], self.c[i], (i + 3) % 4);
            let (ix, iy) = if a % 2 == 1 { (ins[a], ins[i]) } else { (ins[i], ins[a]) };
            let (x, y) = (cx - sx * ix, cy - sy * iy);
            if !self.cut[i] { return vec![[x, y]] }
            let k = c + ic * 2f64.sqrt();
            let (onx, ony) = ([x, cy - sy * (k - ix)], [cx - sx * (k - iy), y]);
            if a % 2 == 0 { vec![ony, onx] } else { vec![onx, ony] }
        }).collect();
        let mut seg = vec![];
        for i in 0..4 {
            if p[i].len() == 2 { seg.push((CUT, p[i][0], p[i][1])) }
            seg.push((i, p[i][p[i].len() - 1], p[(i + 1) % 4][0]));
        }
        seg
    }
    fn touches(&self, p: V2) -> bool { let c = &self.c; c[0][0] - 0.05 < p[0] && p[0] < c[2][0] + 0.05 && c[0][1] - 0.05 < p[1] && p[1] < c[2][1] + 0.05 }
    /// where the spreading mouths let wall i start, u along it
    fn start(&self, i: usize, u: f64, bz: f64, zf: f64) -> f64 {
        let (nn, open, (_, a, b)) = (self.full.len(), self.cb - self.c0, self.full[i]);
        let mut z = bz;
        for (dist, j) in [(u, i + nn - 1), (len(a, b) - u, i + 1)] { if self.full[j % nn].0 == CUT && dist < open { z = z.max(zf - (zf - bz) * dist / open) } }
        z
    }
    fn is_out(&self, k: usize) -> bool { k != CUT && self.out[k] }
    /// where two lot edges meet
    fn corner(&self, k: usize, end: usize) -> bool { !self.cut[(k + end) % 4] }
}
fn bays(l: f64) -> i64 { 2.max(2 * count(l / 3.0)) }
fn groups(l: f64) -> i64 { 2.max(count(l / 3.7)) }

struct Tower<'a> {
    m: &'a mut Mesh, r: Rand, w: f64, d: f64,
    /// half the lot, a hand inside its line
    x: f64, y: f64,
    /// width of a split
    s: f64,
    /// the foot: floors, height, soffit over the arcade; up to `zf` the mouths of the splits spread open
    bf: f64, bz: f64, sof: f64, zf: f64,
    pins: Vec<f64>,
    /// so large that its planting, over half of its triangles, is thinned near too
    big: bool,
    /// the walls and the glass that no leaf grows through (some of the script's do): a ring, and the height of the roof over it
    /// as c + a x + b y
    hold: Vec<V2>, lid: V3,
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    for n in ["Leaf", "Leaf2", "Hedge"] { m.soft.push(n.into()) }
    let (w, d, n) = (lot.w, lot.d, lot.floors as f64);
    let bf = if n < 35.0 { 3.0 } else if n < 55.0 { 4.0 } else { 5.0 };
    let step = 13f64.min(round_even(n * 0.28));
    let pins: Vec<f64> = (0..6).map(|i| (bf + step + i as f64 * step) * FL).collect();
    let bz = bf * FL;
    let mut g = Tower {
        m, r: Rand::new(7), w, d, x: w / 2.0 - 0.05, y: d / 2.0 - 0.05, s: 3.2f64.min(2.2f64.max(0.075 * w.min(d) + 0.5)),
        bf, bz, sof: bz - 0.7, zf: bz + (6.0 * FL).min((pins[0] - bz) * 0.62), pins, big: w * d * n > 120_000.0 || (w + d) * n > 6_400.0, hold: vec![], lid: [0.0; 3],
    };
    g.group(n * FL)
}

impl Tower<'_> {
    // ------------------------------------------------------------------ small parts
    /// upright blade standing `dep` out from the wall point p (near and middle)
    #[allow(clippy::too_many_arguments)]
    fn fin(&mut self, mat: &str, p: V2, d: V2, o: V2, z0: f64, z1: f64, w: f64, dep: f64) {
        if z1 - z0 < 0.05 || self.m.l == 2 { return }
        let (a, b) = (go(p, d, -w / 2.0, o, 0.0), go(p, d, w / 2.0, o, 0.0));
        if self.m.l == 1 && w < 0.25 { // a ridge: as wide and as deep, from any side, with two faces
            let f = go(p, d, 0.0, o, dep);
            self.m.quad(mat, at(a, z0), at(f, z0), at(f, z1), at(a, z1));
            self.m.quad(mat, at(f, z0), at(b, z0), at(b, z1), at(f, z1));
            return;
        }
        let (f, g) = (go(a, d, 0.0, o, dep), go(b, d, 0.0, o, dep));
        self.m.quad(mat, at(f, z0), at(g, z0), at(g, z1), at(f, z1));
        self.m.quad(mat, at(g, z0), at(b, z0), at(b, z1), at(g, z1));
        self.m.quad(mat, at(a, z0), at(f, z0), at(f, z1), at(a, z1));
    }
    /// the same where it stands before a lit wall or a riser: from further off one face, as wide as it looks at a slant
    #[allow(clippy::too_many_arguments)]
    fn post(&mut self, mat: &str, p: V2, d: V2, o: V2, z0: f64, z1: f64, w: f64, dep: f64) {
        if self.m.l != 1 { return self.fin(mat, p, d, o, z0, z1, w, dep) }
        let (a, b) = (go(p, d, -w * 0.7, o, dep / 2.0), go(p, d, w * 0.7, o, dep / 2.0));
        self.m.quad(mat, at(a, z0), at(b, z0), at(b, z1), at(a, z1));
    }
    /// thin level edge on a wall from a to b (further off a thin one is one slope, which hides as much as its front and top)
    #[allow(clippy::too_many_arguments)]
    fn ledge(&mut self, mat: &str, a: V2, b: V2, o: V2, z: f64, h: f64, out: f64, ends: bool) {
        let (p, q) = (go(a, [0.0; 2], 0.0, o, out), go(b, [0.0; 2], 0.0, o, out));
        if self.m.l > 0 && out < 0.3 { return self.m.quad(mat, at(p, z), at(q, z), at(b, z + h), at(a, z + h)) }
        self.m.quad(mat, at(p, z), at(q, z), at(q, z + h), at(p, z + h));
        self.m.quad(mat, at(p, z + h), at(q, z + h), at(b, z + h), at(a, z + h));
        if self.m.l > 0 { return }
        // (what is under a thin one is seen from the street only)
        let was = std::mem::replace(&mut self.m.fine, out < 0.3);
        self.m.quad(mat, at(a, z), at(b, z), at(q, z), at(p, z));
        if ends {
            self.m.quad(mat, at(q, z), at(b, z), at(b, z + h), at(q, z + h));
            self.m.quad(mat, at(a, z), at(p, z), at(p, z + h), at(a, z + h));
        }
        self.m.fine = was;
    }
    /// beam from p to q, h tall along up
    #[allow(clippy::too_many_arguments)]
    fn bar(&mut self, mat: &str, p: V3, q: V3, up: V3, w: f64, h: f64, sink: f64, skip: &str) {
        let v = sub(q, p);
        let l = dot(v, v).sqrt();
        if l < 0.05 { return }
        let x = mul(v, 1.0 / l);
        let z = norm(sub(up, mul(x, dot(up, x))));
        let (o, y) = (sub(mul(add(p, q), 0.5), mul(z, sink)), cross(z, x));
        if self.m.l == 1 && w.max(h) < THIN[1] * 1.3 { // further off only the face on top is left of a thin one
            let (e, a, b) = (mul(y, w / 2.0), add(p, mul(z, h - sink)), add(q, mul(z, h - sink)));
            self.m.quad(mat, sub(a, e), sub(b, e), add(b, e), add(a, e));
            return;
        }
        // (from further off its two ends are not missed)
        if self.m.l == 1 { return self.m.obox(mat, o, x, y, z, l, w, h, "blr") }
        self.m.obox(mat, o, x, y, z, l, w, h, skip);
    }
    /// upright box centred on plan point p: w along the wall, dep across it
    #[allow(clippy::too_many_arguments)]
    fn ob(&mut self, mat: &str, p: V2, d: V2, o: V2, z: f64, w: f64, dep: f64, h: f64, skip: &str) {
        self.m.obox(mat, at(p, z), [d[0], d[1], 0.0], [-o[0], -o[1], 0.0], [0.0, 0.0, 1.0], w, dep, h, skip)
    }
    /// round clump of leaves, c = the centre of its underside. The random numbers are drawn at every level, the leaves only near
    fn blob(&mut self, c: V3, r: f64, h: f64, mat: Option<&'static str>, n: usize) {
        let mat = match mat { Some(m) => m, None => *self.r.choice(&LEAF) };
        let a0 = self.r.random() * 6.0;
        let mut rings: Vec<Vec<V3>> = vec![];
        for (j, (t, k)) in [(0.02, 0.55), (0.36, 1.0), (0.76, 0.74)].into_iter().enumerate() {
            rings.push((0..n).map(|i| {
                let a = a0 + 2.0 * std::f64::consts::PI * i as f64 / n as f64 + j as f64 * 0.5;
                let x = c[0] + r * k * a.cos() * self.r.uniform(0.9, 1.1);
                [x, c[1] + r * k * a.sin() * self.r.uniform(0.9, 1.1), c[2] + h * t]
            }).collect());
        }
        if self.m.l == 2 || self.plain(c[2]) { return }
        for p in rings.iter_mut().flatten() { *p = self.held(*p) }
        for q in rings.windows(2) { for i in 0..n {
            let j = (i + 1) % n;
            self.m.poly(mat, &[q[0][i], q[0][j], q[1][j]]);
            self.m.poly(mat, &[q[0][i], q[1][j], q[1][i]]);
        } }
        let tip = self.held([c[0], c[1], c[2] + h]);
        for i in 0..n { self.m.poly(mat, &[rings[2][i], rings[2][(i + 1) % n], tip]) }
    }
    /// a point of a plant, moved in where it would stand outside `hold`
    fn held(&self, p: V3) -> V3 {
        if self.hold.is_empty() { return p }
        let mut q = [p[0], p[1]];
        for i in 0..self.hold.len() {
            let a = self.hold[i];
            let (_, _, o) = dir(a, self.hold[(i + 1) % self.hold.len()]);
            let e = (q[0] - a[0]) * o[0] + (q[1] - a[1]) * o[1];
            if e > 0.06 { q = go(q, [0.0; 2], 0.0, o, -e - 0.05) }
        }
        let z = self.lid[0] + self.lid[1] * q[0] + self.lid[2] * q[1];
        at(q, if p[2] > z + 0.06 { z - 0.05 } else { p[2] })
    }
    /// planting in plain shapes: further off, and on the very largest towers also near, high over the street
    fn plain(&self, z: f64) -> bool { self.m.l == 1 || self.m.near() && self.big && z > self.bz }
    fn tree(&mut self, p: V2, z: f64, h: f64, r: f64) {
        let [x, y] = p;
        self.m.close_up(|m| m.obox("Dark", at(p, z), [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0], 0.14, 0.14, h * 0.5, "bt"));
        let m = *self.r.choice(&LEAF);
        self.blob([x, y, z + h * 0.3], r, h * 0.5, Some(m), 6);
        self.blob([x + r * 0.12, y - r * 0.1, z + h * 0.58], r * 0.72, h * 0.42, Some(m), 6);
        if !self.plain(z) { return }
        let (q, zq, tip) = (ngon(x, y, r * 1.02, 5, 0.2), z + h * 0.6, self.held([x, y, z + h * 1.02])); // a spindle
        for i in 0..5 {
            let (a, b) = (self.held(at(q[i], zq)), self.held(at(q[(i + 1) % 5], zq)));
            self.m.poly(m, &[a, b, tip]);
            self.m.poly(m, &[b, a, [x, y, z + h * 0.24]]);
        }
    }
    fn hedge(&mut self, p: V2, q: V2, z: f64, r: f64, h: f64) {
        let n = 1.max(count(len(p, q) / (r * 1.75)));
        for i in 0..n {
            let c = lerp2(p, q, (i as f64 + 0.5) / n as f64);
            let r = r * self.r.uniform(0.92, 1.12);
            let h = h * self.r.uniform(0.85, 1.2);
            self.blob(at(c, z), r, h, None, 5);
        }
        if self.plain(z) && len(p, q) > 0.1 {
            let (l, d, o) = dir(p, q);
            let f = |e: f64, k: f64| [go(p, d, -k, o, e), go(q, d, k, o, e), go(q, d, k, o, -e), go(p, d, -k, o, -e)];
            let lid = f(r * 0.55, -0.1);
            self.m.loft("Hedge", &f(r * 0.95, if l > 0.5 { 0.2 } else { 0.0 }), &lid, z, z + h * 0.9);
            let lid: Vec<V3> = lid.iter().map(|p| at(*p, z + h * 0.9)).collect();
            self.m.poly("Hedge", &lid);
        }
    }
    // ------------------------------------------------------------------ one shaft
    fn shaft(&mut self, s: &mut Slab) {
        s.full = s.outline(s.c0, 0.0, 0.0);
        s.flare = s.outline(s.cb, 0.0, 0.0);
        s.ring = s.full.iter().map(|g| g.1).collect();
        let mut z = self.zf;
        for p in &s.pins { s.zs.push((z, Some(*p))); z = p + PF * FL }
        s.zs.push((z, None));
        let s = &*s;
        for i in 0..s.full.len() {
            let ((k, a, b), (_, a0, b0)) = (s.full[i], s.flare[i]);
            self.face(s, k, a, b, self.bz, self.zf, self.zf, a0, b0);
            // (far off a side in a split runs on behind its sky lobbies)
            if self.m.l == 2 && k != CUT && !s.out[k] { self.face(s, k, a, b, self.zf, s.roof(a), s.roof(b), a, b); continue }
            for (z0, z1) in &s.zs { self.face(s, k, a, b, *z0, z1.unwrap_or(s.roof(a)), z1.unwrap_or(s.roof(b)), a, b) }
        }
        for z in &s.pins { self.sky(s, *z) }
        self.lines(s);
        self.top(s);
        self.foot(s);
    }
    /// a stretch of wall; a0 to b0 is its foot where that is wider or narrower than its head
    #[allow(clippy::too_many_arguments)]
    fn face(&mut self, s: &Slab, k: usize, a: V2, b: V2, z0: f64, za: f64, zb: f64, a0: V2, b0: V2) {
        let mat = if k == CUT { "Lining" } else if s.out[k] { "Glass" } else { "Inner" };
        let (l, d, _) = dir(a0, b0);
        let n = bays(l) as f64 * 1.5;
        let u = |p: V2| ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) * n / l;
        self.m.quad_uv(mat, at(a0, z0), at(b0, z0), at(b, zb), at(a, za), [[u(a0), z0], [u(b0), z0], [u(b), zb], [u(a), za]], [n, s.peak]);
    }
    /// dark break: a sky lobby two floors tall, set back behind a planted terrace
    fn sky(&mut self, s: &Slab, z: f64) {
        let pin = s.outline(s.c0, PIN, PIN * 0.45);
        let z1 = z + PF * FL;
        for i in 0..pin.len() {
            let ((k, a, b), (_, a1, b1)) = (s.full[i], pin[i]);
            let (l, d, o) = dir(a1, b1);
            if self.m.l == 2 { // the lit wall behind its bronze posts, and below the planting; a side in a split runs past
                if k == CUT || s.out[k] {
                    self.m.quad("LobbyFar", at(a1, z), at(b1, z), at(b1, z1), at(a1, z1));
                    if k == CUT { self.m.quad("Pave", at(a, z), at(b, z), at(b1, z), at(a1, z)) }
                    else {
                        let q = |p: V2, e: f64, h: f64| at(go(p, d, 0.0, o, -e), z + h);
                        self.m.quad("Planting", q(a, 0.3, 0.7), q(b, 0.3, 0.7), q(b, 1.9, 2.4), q(a, 1.9, 2.4));
                        for e in [[q(a, 1.9, 0.0), q(a, 0.3, 0.7), q(a, 1.9, 2.4)], [q(b, 0.3, 0.7), q(b, 1.9, 0.0), q(b, 1.9, 2.4)]] { self.m.poly("Planting", &e) }
                        if s.corner(k, 1) { // what stands in the open corner
                            let c = go(b, d, -0.95, o, -0.95);
                            let e = [(d[0] - o[0]) * 0.4, (d[1] - o[1]) * 0.4];
                            let (p, q) = ([c[0] - e[0], c[1] - e[1]], [c[0] + e[0], c[1] + e[1]]);
                            self.m.quad("LobbyFar", at(p, z), at(q, z), at(q, z1), at(p, z1));
                        }
                        let (p, q) = (go(a1, d, 0.3, o, 0.2), go(b1, d, -0.3, o, 0.2));
                        self.m.quad("Glow", at(p, z1 - 1.3), at(q, z1 - 1.3), at(q, z1 - 0.45), at(p, z1 - 0.45));
                    }
                }
                if s.is_out(k) { self.sky_planting(s, k, a, b, d, o, z, z1) }
                // (its back, where the lobby beside it opens to it)
                else if k != CUT { for (p, q, u, v) in [(a, a1, 0.0, 0.3), (b1, b, -0.3, 0.0)] { if len(p, q) > 0.05 { let (p, q) = (go(p, d, u, o, 0.0), go(q, d, v, o, 0.0)); self.m.quad("Lining", at(q, z), at(p, z), at(p, z1), at(q, z1)) } } }
                continue;
            }
            self.m.quad_uv(if k == CUT || s.out[k] { "Lobby" } else { "Inner" }, at(a1, z), at(b1, z), at(b1, z1), at(a1, z1), [[0.0, z], [l, z], [l, z1], [0.0, z1]], [l, s.peak]);
            if len(a, a1) + len(b, b1) < 0.01 { continue }
            self.m.quad("Pave", at(a, z), at(b, z), at(b1, z), at(a1, z));
            self.m.quad("Lining", at(a1, z1), at(b1, z1), at(b, z1), at(a, z1));
            if !s.is_out(k) { continue }
            let n = 2.max(count(l / 1.85));
            for q in 0..=n { self.post("Bronze", go(a1, d, l * q as f64 / n as f64, o, 0.0), d, o, z, z1, 0.16, 0.2) }
            self.ledge("Bronze", a1, b1, o, z + FL - 0.15, 0.3, 0.14, false);
            let n = self.m.pick(n, 1, 0); // (the posts stand before it)
            for q in 0..n {
                let (u, v) = (l * q as f64 / n as f64, l / n as f64);
                let (p, q) = (go(a1, d, u + 0.18, o, 0.05), go(a1, d, u + v - 0.18, o, 0.05));
                self.m.quad("Glow", at(p, z1 - 1.5), at(q, z1 - 1.5), at(q, z1 - 0.25), at(p, z1 - 0.25));
            }
            self.sky_planting(s, k, a, b, d, o, z, z1);
        }
        self.belt(s, &s.full, z - 0.62, self.m.pick(0.62, 0.62, 1.4), 0.34, "Line"); // (far off it takes in the planter)
        self.belt(s, &s.full, z1, 0.62, 0.34, "Line");
    }
    /// the terrace of a sky lobby: columns, a long planter, trees
    #[allow(clippy::too_many_arguments)]
    fn sky_planting(&mut self, s: &Slab, k: usize, a: V2, b: V2, d: V2, o: V2, z: f64, z1: f64) {
        let ll = len(a, b);
        let m = groups(ll);
        let af = |u: f64, i: f64| go(a, d, u, o, -i);
        let (u0, u1) = (0.35, ll - if s.corner(k, 1) { 1.35 } else { 0.35 });
        for q in 1..m { self.ob("Bronze", af(ll * q as f64 / m as f64, 0.95), d, o, z, 0.26, 0.26, z1 - z, self.m.pick("bt", "btk", "")) }
        if self.m.mid() { self.ob("Line", af((u0 + u1) / 2.0, 0.55), d, o, z, u1 - u0, 0.8, 0.7, if self.m.near() { "b" } else { "bk" }) }
        self.hedge(af(u0 + 0.1, 0.55), af(u1 - 0.1, 0.55), z + 0.62, 0.5, 0.9);
        for q in 0..m {
            let u = ll * (q as f64 + 0.5) / m as f64;
            if u < u1 - 0.4 { self.tree(af(u, 0.62), z + 0.5, 3.6, 1.0) }
        }
        if s.corner(k, 1) { self.ob("Bronze", af(ll - 0.95, 0.95), d, o, z, 0.34, 0.34, z1 - z, "bt") }
    }
    /// a band round the lot edges and the cut corners, mitred
    fn belt(&mut self, s: &Slab, seg: &[Seg], z: f64, h: f64, out: f64, mat: &str) {
        let n = seg.len();
        let on = |k: usize| k == CUT || s.out[k];
        for i in 0..n {
            let (k, a, b) = seg[i];
            if !on(k) { continue }
            let (_, d, o) = dir(a, b);
            let g = |w: usize| {
                if !on(seg[w].0) { return 0.0 }
                let (_, e, _) = dir(seg[w].1, seg[w].2);
                out * if (d[0] * e[0] + d[1] * e[1]).abs() > 0.3 { 0.4142 } else { 1.0 }
            };
            let (e0, e1) = (g((i + n - 1) % n), g((i + 1) % n));
            let (p, q) = (go(a, d, -e0, o, out), go(b, d, e1, o, out));
            if self.m.l == 2 { let e = if h > 1.3 { -0.3 } else { 0.0 }; self.m.quad(mat, at(p, z), at(q, z), at(go(b, d, 0.0, o, e), z + h), at(go(a, d, 0.0, o, e), z + h)); continue }
            self.m.quad(mat, at(p, z), at(q, z), at(q, z + h), at(p, z + h));
            self.m.quad(mat, at(p, z + h), at(q, z + h), at(b, z + h), at(a, z + h));
            if self.m.l == 1 { continue }
            self.m.quad(mat, at(a, z), at(b, z), at(q, z), at(p, z));
            if e1 == 0.0 { self.m.quad(mat, at(q, z), at(b, z), at(b, z + h), at(q, z + h)) }
            if e0 == 0.0 { self.m.quad(mat, at(a, z), at(p, z), at(p, z + h), at(a, z + h)) }
        }
    }
    fn lines(&mut self, s: &Slab) {
        if self.m.l == 2 { return self.lines_far(s) }
        let (bz, zf, near) = (self.bz, self.zf, self.m.near());
        let hb = (2.6 * FL).min(s.rise * 0.4); // height of the louvre face at the back
        let nn = s.full.len();
        for i in 0..nn {
            let (k, a, b) = s.full[i];
            let (l, d, o) = dir(a, b);
            let on = [o[0], o[1], 0.0];
            let p = |u: f64| go(a, d, u, o, 0.0);
            let (cs, ce) = (s.full[(i + nn - 1) % nn].0 == CUT, s.full[(i + 1) % nn].0 == CUT);
            let (_, fa, fb) = s.flare[i];
            let zst = |u: f64| s.start(i, u, bz, zf);
            if k == CUT { // the lining: upright ribs, close up also shadow joints
                for t in [0.03, 0.35, 0.65, 0.97] {
                    let (q, w) = (p(l * t), if 0.1 < t && t < 0.9 { 0.16 } else { 0.1 });
                    if !near && w < 0.12 { continue }
                    self.bar("Bronze", at(lerp2(fa, fb, t), bz + 0.3), at(q, zf), on, w, 0.18, 0.0, "b");
                    for (z0, z1) in &s.zs { self.fin("Bronze", q, d, o, *z0, z1.unwrap_or(s.roof(q)) - 0.1, w, 0.18) }
                }
                for (z0, z1) in &s.zs {
                    let mut z = z0 + 2.0 * FL;
                    while near && z < z1.unwrap_or(s.roof(a).min(s.roof(b))) - 1.0 { self.ledge("Dark", p(0.12), p(l - 0.12), o, z, 0.14, 0.04, false); z += 2.0 * FL }
                }
                continue;
            }
            if s.out[k] {
                // the bright edge follows the spreading mouth down to the street
                for (c, f, g, sg) in [(cs, fa, a, 1.0), (ce, fb, b, -1.0)] {
                    if c { self.bar("Line", at(go(f, d, sg * 0.3, o, 0.0), bz + 0.2), at(go(g, d, sg * 0.3, o, 0.0), zf + 0.1), on, 0.6, 0.46, 0.0, "b") }
                }
                let n = groups(l);
                let mut li = vec![(0.3, "Line", 0.6, 0.46), if ce { (l - 0.3, "Line", 0.6, 0.46) } else { (l - 0.07, "Line", 1.06, 0.46) }, (0.95, "Steel", 0.12, 0.24), (l - 0.95, "Steel", 0.12, 0.24)];
                for q in 1..n { let u = l * q as f64 / n as f64; li.extend([(u, "Line", 0.26, 0.44), (u - 0.52, "Steel", 0.13, 0.26), (u + 0.52, "Steel", 0.13, 0.26)]) }
                for (u, mt, w, dep) in li {
                    for (j, (z0, z1)) in s.zs.iter().enumerate() { self.fin(mt, p(u), d, o, if j == 0 { zst(u) } else { z0 + 0.1 }, z1.unwrap_or(s.roof(p(u))) - 0.05, w, dep) }
                }
                self.floor_edges(s, i);
            } else {
                let n = bays(l);
                for q in 0..=n {
                    let (u, wide) = (l * q as f64 / n as f64, q % 2 == 0);
                    self.fin("Bronze", p(u), d, o, if zst(u) > bz { zst(u) } else { 0.0 }, s.roof(p(u)) - 0.05, if wide { 0.42 } else { 0.24 }, 0.36);
                    if (cs && u < 2.6) || (ce && l - u < 2.6) {
                        let w = if wide { 0.21 } else { 0.12 };
                        for z in &s.pins { self.m.quad("Bronze", at(p(u + w), *z), at(p(u - w), *z), at(p(u - w), z + PF * FL), at(p(u + w), z + PF * FL)) }
                    }
                }
            }
            if k == (s.fall + 2) % 4 { // the tall back of the winter garden: a bronze louvre face
                let zt = s.roof(a) - 0.5;
                let zb = zt - hb;
                let (pa, pb) = (go(a, d, 0.3, o, 0.05), go(b, d, -0.3, o, 0.05));
                self.m.quad("Dark", at(pa, zb), at(pb, zb), at(pb, zt), at(pa, zt));
                self.ledge("Bronze", a, b, o, zb - 0.25, 0.5, 0.5, true);
                self.ledge("Bronze", a, b, o, zb + hb * 0.5 - 0.12, 0.24, 0.42, true);
                let m = count((hb - 0.4) / 0.62);
                let f = |u: f64, h: f64, e: f64| at(go(a, d, u, o, e), h);
                for q in 0..m {
                    let z = zb + 0.35 + (hb - 0.5) * q as f64 / m as f64;
                    let (u, v) = (0.3, l - 0.3);
                    self.m.quad("Bronze", f(u, z, 0.32), f(v, z, 0.32), f(v, z + 0.36, 0.1), f(u, z + 0.36, 0.1));
                    if near { self.m.quad("Bronze", f(u, z - 0.02, 0.1), f(v, z - 0.02, 0.1), f(v, z, 0.32), f(u, z, 0.32)) }
                }
            }
        }
    }
    /// thin floor edges of outer wall i, between the bright corner lines
    fn floor_edges(&mut self, s: &Slab, i: usize) {
        let (bz, zf, nn) = (self.bz, self.zf, s.full.len());
        let (_, a, b) = s.full[i];
        let (l, d, o) = dir(a, b);
        let (cs, ce, open) = (s.full[(i + nn - 1) % nn].0 == CUT, s.full[(i + 1) % nn].0 == CUT, s.cb - s.c0);
        let p = |u: f64| go(a, d, u, o, 0.0);
        let (ra, rb) = (s.roof(a), s.roof(b));
        for (j, (z0, z1)) in s.zs.iter().enumerate() {
            let zz = if j == 0 { bz } else { *z0 };
            let mut f = 1.0;
            while zz + f * FL < z1.unwrap_or(ra.max(rb)) - 0.8 {
                let z = zz + f * FL + 0.02;
                f += 1.0;
                let (mut u0, mut u1) = (0.6, l - 0.6);
                if j == 0 && z < zf { let q = (zf - z) / (zf - bz) * open; if cs { u0 += q } if ce { u1 -= q } }
                if z1.is_none() && ra.min(rb) < z + 0.6 {
                    if (ra - rb).abs() < 0.1 { continue }
                    let c = l * (z + 0.6 - ra) / (rb - ra);
                    if rb > ra { u0 = u0.max(c) } else { u1 = u1.min(c) }
                }
                if u1 - u0 < 0.5 { continue }
                self.ledge("Steel", p(u0), p(u1), o, z, 0.16, 0.1, false);
            }
        }
    }
    /// The same walls from a kilometre off: one blunt blade for three thin lines, one broad ridge for a pair of bronze ones.
    fn lines_far(&mut self, s: &Slab) {
        let nn = s.full.len();
        for i in 0..nn {
            let (k, a, b) = s.full[i];
            if k == CUT { continue }
            let (l, d, o) = dir(a, b);
            let (cs, ce) = (s.full[(i + nn - 1) % nn].0 == CUT, s.full[(i + 1) % nn].0 == CUT);
            let (fa, fb) = (s.flare[i].1, s.flare[i].2);
            if s.out[k] {
                for (c, f, g, x, y) in [(cs, fa, a, 0.0, 0.75), (ce, fb, b, -0.75, 0.0)] {
                    if c { let (p, q) = (|u: f64| go(f, d, u, o, 0.3), |u: f64| go(g, d, u, o, 0.3)); self.m.quad("Line", at(p(x), self.bz), at(p(y), self.bz), at(q(y), self.zf), at(q(x), self.zf)) }
                }
                let n = groups(l);
                for (j, (z0, z1)) in s.zs.iter().enumerate() {
                    let foot = |c: bool| if j == 0 && !c { self.bz } else { *z0 };
                    let top = |p: V2| at(p, z1.unwrap_or(s.roof(p)));
                    // the bright corner lines with both flanks (at a corner the next side has the other one)
                    for (c, skip, p) in [(cs, 0, [(0.0, 0.0), (0.0, 0.46), (0.6, 0.46), (0.6, 0.0)]), (ce, 2, [(l - 0.6, 0.0), (l - 0.6, 0.46), (l, 0.46), (l, 0.0)])] {
                        let p = p.map(|(u, e)| go(a, d, if c { u } else if u == l { l + 0.46 } else if u == 0.0 { -0.46 } else { u }, o, e));
                        for (i, w) in p.windows(2).enumerate() {
                            if !c && i == skip { continue }
                            self.m.quad("Line", at(w[0], foot(c)), at(w[1], foot(c)), top(w[1]), top(w[0]));
                        }
                    }
                    for q in 1..n { // the lines in threes
                        let u = l * q as f64 / n as f64;
                        let z0 = if j == 0 { s.start(i, u, self.bz, self.zf) } else { *z0 };
                        let p = [(-0.45, 0.05), (-0.13, 0.44), (0.13, 0.44), (0.45, 0.05)].map(|(x, e)| go(a, d, u + x, o, e));
                        for w in p.windows(2) { self.m.quad("Line", at(w[0], z0), at(w[1], z0), top(w[1]), top(w[0])) }
                    }
                }
                self.floor_edges(s, i);
            } else {
                let n = bays(l) / 2;
                for q in 0..=n { // one ridge for a pair of blades, so that sun and shade fall on its flanks
                    let u = l * q as f64 / n as f64;
                    let v = 0.36 * l / n as f64;
                    let us = [(u - v).max(0.0), u, (u + v).min(l)];
                    let z0 = us.map(|u| s.start(i, u, self.bz, self.zf)).into_iter().fold(self.bz, f64::max);
                    let z0 = if z0 > self.bz { z0 } else { 0.0 };
                    let p = [(us[0], 0.05), (u, 0.45), (us[2], 0.05)].map(|(x, e)| go(a, d, x, o, e));
                    for (j, w) in p.windows(2).enumerate() {
                        if q == 0 && j == 0 || q == n && j == 1 { continue }
                        self.m.quad("InnerFar", at(w[0], z0), at(w[1], z0), at(w[1], s.roof(w[1])), at(w[0], s.roof(w[0])));
                    }
                }
                // the blades at its ends show a flank: at the mouth of the split to the street
                for (c, p, f, sg) in [(cs, a, fa, 1.0), (ce, b, fb, -1.0)] {
                    let ((e0, e1), u, z) = (if sg > 0.0 { (0.0, 0.45) } else { (0.45, 0.0) }, if c { -0.2 * sg } else { 0.0 }, if c { self.zf } else { 0.0 });
                    let q = |p: V2, e: f64, z: f64| at(go(p, d, u, o, e), z);
                    self.m.quad("Bronze", q(p, e0, z), q(p, e1, z), q(p, e1, s.roof(p)), q(p, e0, s.roof(p)));
                    if c { self.m.quad("Bronze", q(f, e0, self.bz), q(f, e1, self.bz), q(p, e1, self.zf), q(p, e0, self.zf)) }
                }
            }
            if k == (s.fall + 2) % 4 { // the louvres
                let zt = s.roof(a) - 0.4;
                let zb = zt - (2.6 * FL).min(s.rise * 0.4);
                let p = [(0.0, 0.0), (0.0, 0.4), (l, 0.4), (l, 0.0)].map(|(u, e)| go(a, d, u, o, e));
                for w in p.windows(2) { self.m.quad("Bronze", at(w[0], zb), at(w[1], zb), at(w[1], zt), at(w[0], zt)) }
            }
        }
    }
    // ------------------------------------------------------------------ the winter garden
    fn top(&mut self, s: &Slab) {
        let ring = &s.ring;
        let (d, o) = SIDE[s.fall];
        let (inn, nr, t, run) = ([-o[0], -o[1]], s.nr, s.t, s.run);
        let band = |e0: f64, e1: f64| half(&half(ring, |p| s.e(p) - e0), |p| e1 - s.e(p));
        let Some(&(_, a, b)) = s.full.iter().find(|g| g.0 == s.fall) else { return };
        let l = len(a, b);
        let pos = |u: f64, e: f64| go(a, d, u, inn, e);
        let sl = (1.0 + t * t).sqrt();
        let rb = if run < 16.0 { 3.6 } else { 5.2 } / sl;
        let e0 = 0.55;
        let r = 3.max(count((run - rb - e0) / (FL / t)));
        let fe = (run - rb - e0) / r as f64;
        let g = 2.max(count(r as f64 * 0.55));
        let hh = 2.6;
        let far = self.m.l == 2;
        if far { // a green and a pale band for each terrace, then glass and louvres
            let v = |p: V2| (p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1];
            let (v0, v1) = (ring.iter().map(|p| v(*p)).fold(f64::MAX, f64::min), ring.iter().map(|p| v(*p)).fold(f64::MIN, f64::max));
            let bed = |e0: f64, e1: f64| half(&half(&band(e0, e1), |p| v(p) - v0 - EDGE), |p| v1 - EDGE - v(p));
            for i in 0..g {
                let e = |x: f64| if i == 0 && x == 0.0 { 0.0 } else { e0 + fe * (i as f64 + x) };
                let green = if i == 1 { -0.2 } else { 0.0 };
                self.tile(s, if i == 0 { "Planter" } else { "Garden" }, &bed(e(green), e(0.4)), 0.0);
                self.tile(s, "Terrace", &bed(e(0.4), e(if i == 0 { 0.8 } else { 1.0 })), 0.0);
            }
            // along its side walls the garden shows how deep it lies: the wall, and a slope up to the bands
            for (u, sg) in [(v0, 1.0), (v1, -1.0)] {
                let Some(c) = clip(ring, pos(u + sg * 0.05, 0.0), inn) else { continue };
                let (e0, e1) = (c.0.max(0.0), c.1.min(e0 + fe * g as f64));
                let p = |x: f64, e: f64, h: f64| s.at(pos(u + sg * x, e), h);
                let (foot, wall, lip) = ([p(0.0, e0, -DEEP), p(0.0, e1, -DEEP)], [p(0.0, e0, 0.0), p(0.0, e1, 0.0)], [p(EDGE, e0, 0.0), p(EDGE, e1, 0.0)]);
                for (mat, mut q) in [("Stone", vec![foot[0], foot[1], wall[1], wall[0]]), ("Garden", vec![foot[0], lip[0], lip[1], foot[1]]), ("Garden", vec![foot[1], lip[1], wall[1]])] {
                    if sg < 0.0 { q.reverse() }
                    self.m.poly(mat, &q);
                }
            }
            self.tile(s, "RoofFar", &band(e0 + fe * g as f64, run - rb), 0.0);
            self.tile(s, "Louvre", &band(run - rb, run - 0.75), 0.0);
            self.tile(s, "LobbyFar", &band(run - 0.75, run - 0.3), 0.0);
        }
        // glass: clear at the garden, frosted in thickening bands, then whole
        for i in 0..if far { 0 } else { r } {
            let q0 = e0 + fe * i as f64;
            if i < g {
                if i == g - 1 { for j in [1.0, 2.0] { self.tile(s, "RoofGlass", &band(q0 + fe * (j + 1.0 - 0.3 * j) / 3.0, q0 + fe * (j + 1.0) / 3.0), 0.0) } }
            } else { self.tile(s, "RoofShade", &band(q0, q0 + 0.2 * fe), 0.0); self.tile(s, "RoofGlass", &band(q0 + 0.2 * fe, q0 + fe), 0.0) }
        }
        // terraces behind the clear glass
        self.hold = ring.clone();
        self.lid = [s.low + s.m * t, -o[0] * t, -o[1] * t];
        let n = groups(l);
        for i in 0..g {
            let q0 = if i == 0 { 0.0 } else { e0 + fe * i as f64 };
            let q1 = e0 + fe * (i + 1) as f64;
            let pb = band(q0, q1);
            let zf = if i == 0 { s.low - hh } else { s.low + (e0 + fe * i as f64) * t - hh };
            let floor: Vec<V3> = pb.iter().map(|p| at(*p, zf)).collect();
            if !far { self.m.poly("Pave", &floor) }
            for j in 0..if far { 0 } else { pb.len() } {
                let (p, q) = (pb[j], pb[(j + 1) % pb.len()]);
                if (s.e(p) - s.e(q)).abs() < 1e-3 && s.e(p) > 0.1 { continue } // the riser, below
                let (_, _, w) = dir(p, q);
                let (p, q) = (go(p, w, -0.06, w, 0.0), go(q, w, -0.06, w, 0.0));
                self.m.quad("Stone", at(q, zf), at(p, zf), at(p, s.roof(p) - 0.05), at(q, s.roof(q) - 0.05));
            }
            let Some((u0, u1)) = clip(ring, pos(0.0, q1), d) else { continue };
            let zn = if i < g - 1 { s.low + q1 * t - hh } else { s.low + q1 * t };
            let (pa, pe) = (pos(u0, q1), pos(u1, q1));
            if !far { self.m.quad("Glow", at(pa, zf), at(pe, zf), at(pe, zn), at(pa, zn)) }
            let m = if far { -1 } else { 2.max(count((u1 - u0) / 1.6)) };
            // (the script's first and last one stand half outside the shaft's wall)
            for q in 0..=m { self.post("Bronze", pos(cl(u0 + (u1 - u0) * q as f64 / m as f64, u0 + 0.17, u1 - 0.17), q1), d, o, zf, zn, 0.2, 0.16) }
            if !far { self.ledge("Line", pa, pe, o, if i == g - 1 { zf + FL - 0.62 } else { zn - 0.55 }, 0.55, 0.35, false) }
            if self.m.near() { self.ledge("Bronze", pa, pe, o, zf + 0.9, 0.1, 0.1, false) }
            if i == g - 1 && !far { self.ledge("Line", pa, pe, o, zn - 0.75, 0.5, 0.2, false) }
            if let Some((c0, c1)) = clip(ring, pos(0.0, q0 + 0.75), d) {
                let (w0, w1) = (c0 + 0.45, c1 - 0.45);
                self.ob("Line", pos((w0 + w1) / 2.0, q0 + 0.72), d, o, zf, w1 - w0, 0.7, 0.55, "b");
                self.hedge(pos(w0 + 0.1, q0 + 0.72), pos(w1 - 0.1, q0 + 0.72), zf + 0.5, 0.62, 1.0);
            }
            let e = q0 + (q1 - q0) * 0.55;
            let Some((c0, c1)) = clip(ring, pos(0.0, e), d) else { continue };
            for q in -3..n + 3 {
                let u = l * (q as f64 + 0.5) / n as f64;
                if c0 + 0.9 < u && u < c1 - 0.9 { let p = pos(u + self.r.uniform(-0.3, 0.3), e); let h = self.r.uniform(3.6, 4.2); self.tree(p, zf, h, 1.35) }
            }
        }
        self.hold.clear();
        // ribs: each group of three wall lines folds over the edge; glazing bars by floor and by pane
        let rr = l / n as f64;
        let mut us: Vec<(f64, usize)> = (-8..n + 9).map(|q| (l * q as f64 / n as f64, 1)).collect();
        for q in 0..us.len() { let u = us[q].0; us.extend([(u + rr / 2.0, 0), (u - 0.52, 2), (u + 0.52, 2)]) }
        for (u, big) in &us {
            let Some(c) = clip(ring, pos(*u, 0.0), inn) else { continue };
            let (t0, t1) = (c.0.max(if *big != 2 { 0.3 } else { e0 + fe * g as f64 }), c.1.min(run - rb));
            if t1 - t0 < 0.4 { continue }
            if far { // one flat strip on the glass, up to the ridge
                if *big == 1 { self.m.quad("Line", s.at(pos(u - 0.3, t0), 0.3), s.at(pos(u + 0.3, t0), 0.3), s.at(pos(u + 0.3, t1), 0.3), s.at(pos(u - 0.3, t1), 0.3)) }
                continue;
            }
            let (w, h, m) = [(0.12, 0.18, "Steel"), (0.36, 0.55, "Line"), (0.12, 0.24, "Steel")][*big];
            self.bar(m, s.at(pos(*u, t0), 0.0), s.at(pos(*u, t1), 0.0), nr, w, h, 0.0, "b");
        }
        if far { return self.coping(s) }
        for i in 0..r {
            if i > 0 { self.across(s, "Line", e0 + fe * i as f64, 0.2, 0.3, 0.0, nr) }
            for j in if !self.m.near() { &[][..] } else if i >= g - 1 { &[1.0, 2.0][..] } else { &[1.5][..] } { self.across(s, "Steel", e0 + fe * (i as f64 + j / 3.0), 0.08, 0.12, 0.0, nr) }
        }
        // louvred plant bay under the ridge
        let g0 = run - rb;
        self.tile(s, "Dark", &band(g0, run - 0.3), -0.3);
        self.across(s, "Bronze", g0, 0.36, 0.62, 0.3, nr);
        let m = 4.max(count(rb * sl / 0.72));
        let tilt = norm(add(nr, mul([o[0], o[1], -t], 0.55)));
        for i in 1..m { self.across(s, "Bronze", g0 + (rb - 0.5) * i as f64 / m as f64, 0.12, 0.6, 0.25, tilt) }
        for (u, big) in &us {
            if *big != 1 { continue }
            if let Some(c) = clip(ring, pos(*u, 0.0), inn) {
                if c.1 > g0 + 0.8 { self.bar("Bronze", s.at(pos(*u, c.0.max(g0)), 0.0), s.at(pos(*u, c.1 - 0.2), 0.0), nr, 0.3, 0.5, 0.1, "b") }
            }
        }
        // gutter
        self.across(s, "Dark", 0.62, 0.34, 0.14, 0.06, nr);
        self.across(s, "Bronze", 0.86, 0.14, 0.42, 0.05, nr);
        self.coping(s);
    }
    /// a mitred coping: pale on the lot edges, bronze in the splits and along the ridge
    fn coping(&mut self, s: &Slab) {
        let (ring, sl) = (&s.ring, (1.0 + s.t * s.t).sqrt());
        let (po, pi, cnt, hi, lo) = (offs(ring, 0.58), offs(ring, -0.3), ring.len(), 0.55, -0.45);
        let v = |p: V2, h: f64| at(p, s.roof(p) + h * sl);
        for i in 0..cnt {
            let (k, j) = (s.full[i].0, (i + 1) % cnt);
            let back = k == (s.fall + 2) % 4;
            let mt = if s.is_out(k) && !back { "Line" } else { "Bronze" };
            self.m.quad(mt, v(po[i], lo), v(po[j], lo), v(po[j], hi), v(po[i], hi));
            if self.m.l == 2 && k != s.fall { self.m.quad(mt, v(po[i], hi), v(po[j], hi), v(pi[j], 0.1), v(pi[i], 0.1)); continue }
            self.m.quad(mt, v(po[i], hi), v(po[j], hi), v(pi[j], hi), v(pi[i], hi));
            self.m.quad(mt, v(pi[j], lo), v(pi[i], lo), v(pi[i], hi), v(pi[j], hi));
            if self.m.near() { self.m.quad(mt, v(ring[i], lo), v(ring[j], lo), v(po[j], lo), v(po[i], lo)) }
            if !back || self.m.l == 2 { continue }
            // ridge beam and the rail of the window washing cradle
            let (l, e, oo) = dir(ring[i], ring[j]);
            let z = s.roof(ring[i]) + hi * sl;
            let p = |u: f64, q: f64| go(s.full[i].1, e, u, oo, -q);
            let m = 2.max(count(l / 2.4));
            for q in 0..=m { for w in [-0.3, 0.12] { self.ob("Bronze", p(0.15 + (l - 0.3) * q as f64 / m as f64, w), e, oo, z - 0.5, 0.12, 0.12, 1.25, "bt") } }
            for w in [-0.3, 0.12] { self.bar("Bronze", at(p(0.0, w), z + 0.7), at(p(l, w), z + 0.7), [0.0, 0.0, 1.0], 0.14, 0.16, 0.0, "") }
        }
    }
    /// a piece of the roof plane, h above it
    fn tile(&mut self, s: &Slab, mat: &str, b: &[V2], h: f64) {
        let p: Vec<V3> = b.iter().map(|p| s.at(*p, h)).collect();
        if !p.is_empty() { self.m.poly_uv(mat, &p, b, [0.0; 2]) }
    }
    /// a beam across the whole roof, e in from the eaves
    #[allow(clippy::too_many_arguments)]
    fn across(&mut self, s: &Slab, mat: &str, e: f64, w: f64, h: f64, sink: f64, up: V3) {
        let (d, o) = SIDE[s.fall];
        let Some(a) = s.full.iter().find(|g| g.0 == s.fall).map(|g| g.1) else { return };
        let p = go(a, d, 0.0, o, -e);
        if let Some(c) = clip(&s.ring, p, d) { self.bar(mat, s.at(go(p, d, c.0 + 0.05, o, 0.0), 0.0), s.at(go(p, d, c.1 - 0.05, o, 0.0), 0.0), up, w, h, sink, "blr") }
    }
    // ------------------------------------------------------------------ the foot
    fn foot(&mut self, s: &Slab) {
        let (bz, sof, near, far) = (self.bz, self.sof, self.m.near(), self.m.l == 2);
        let lob = s.outline(s.cb, LOB, 0.0);
        let nn = lob.len();
        for i in 0..nn {
            let ((k, a, b), (_, a1, b1)) = (s.flare[i], lob[i]);
            if len(a1, b1) < 0.1 { continue }
            let (l, d, o) = dir(a1, b1);
            if !far || !s.is_out(k) { self.m.quad_uv(if k != CUT && !s.out[k] { "Lining" } else { "Lobby" }, at(a1, 0.0), at(b1, 0.0), at(b1, bz), at(a1, bz), [[0.0, 0.0], [l, 0.0], [l, bz], [0.0, bz]], [l, bz]) }
            if len(a, a1) + len(b, b1) > 0.01 && !far { self.m.quad("Lining", at(a1, sof), at(b1, sof), at(b, sof), at(a, sof)) }
            if !s.is_out(k) { continue }
            let ll = len(a, b);
            let af = |u: f64, e: f64| go(a, d, u, o, -e);
            let ai = |u: f64, e: f64| go(a1, d, u, o, e);
            let (c0, c1) = (s.flare[(i + nn - 1) % nn].0 == CUT, s.flare[(i + 1) % nn].0 == CUT);
            let m = 1.max(count((ll - 1.2) / 4.0));
            let us: Vec<f64> = (0..=m).map(|q| 0.62 + (ll - 1.24) * q as f64 / m as f64).collect();
            for (q, u) in us.iter().enumerate() {
                let (first, last) = (q == 0, q as i64 == m);
                if last && !c1 { continue } // the next side builds the shared corner
                let cor = first && !c0;
                let (w, dd, p) = (if cor { 1.24 } else { 1.0 }, 1.24, af(*u, 0.62));
                if far { // only the corners have sides; the others are a sheet, as wide as they look at a slant
                    if cor { self.ob("Stone", p, d, o, 0.1, w, dd, sof - 0.1, "bt"); continue }
                    let (h, z) = (w / 2.0 + 0.175, [0.1, sof]);
                    let c = |e: f64, z: f64| at(af(u + e, 0.2), z);
                    self.m.quad("Stone", c(-h, z[0]), c(h, z[0]), c(h, z[1]), c(-h, z[1]));
                    // (the one next to a corner is seen from the side and from behind)
                    for (on, h) in [(q == 1 && !c0, h), (q as i64 == m - 1 && !c1, -h)] {
                        if !on { continue }
                        self.m.quad("Stone", c(h.abs(), z[0]), c(-h.abs(), z[0]), c(-h.abs(), z[1]), c(h.abs(), z[1]));
                        let f = |e: f64, z: f64| at(af(u - h, e), z);
                        let (e0, e1) = if h > 0.0 { (1.24, 0.2) } else { (0.2, 1.24) };
                        self.m.quad("Stone", f(e0, z[0]), f(e1, z[0]), f(e1, z[1]), f(e0, z[1]));
                    }
                    continue;
                }
                if near {
                    self.ob("Stone", p, d, o, 0.1, w + 0.36, dd + 0.36, 0.75, "b");
                    self.ob("Bronze", p, d, o, 0.85, w + 0.12, dd + 0.12, 0.14, "b");
                    self.ob("Bronze", p, d, o, sof - 2.62, w + 0.12, dd + 0.12, 0.16, "");
                }
                let z = self.m.pick(0.97, 0.1, 0.1);
                self.ob("Stone", p, d, o, z, w, dd, sof - z - 2.6 + self.m.pick(0.0, 0.12, 0.0), if near || cor { "bt" } else { "btk" });
                if !cor { self.ob("Bronze", af(*u, -0.02), d, o, 1.4, 0.2, 0.12, sof - 4.6, if near { "bk" } else { "tblrk" }) } // a groove of bronze up the face
                // spreading head: the three wall lines gather into one column
                let h0 = w / 2.0;
                let (hl, hr) = (h0 + if first { 0.0 } else { 0.85 }, h0 + if last { 0.0 } else { 0.85 });
                let sq = |l: f64, r: f64, y0: f64, y1: f64| [af(u - l, y0), af(u + r, y0), af(u + r, y1), af(u - l, y1)];
                self.m.loft("Stone", &sq(h0, h0, 0.0, dd), &sq(hl, hr, 0.0, dd), sof - 2.48, sof);
                if cor { self.m.loft("Stone", &sq(h0, h0, 1.24, 1.24), &sq(h0, h0, 1.24, 2.09), sof - 2.48, sof) } // it also spreads round the corner
            }
            // lobby wall: stone sill, bronze mullions, a lit mezzanine
            if far { // the lobby wall and what stands before it: planting, the lit mezzanine, tall dark glass
                let (p, q) = (ai(0.0, 0.0), ai(l, 0.0));
                self.m.quad("FootBed", at(af(0.0, 0.25), 0.1), at(af(ll, 0.25), 0.1), at(af(ll, LOB - 0.05), 2.3), at(af(0.0, LOB - 0.05), 2.3));
                for (m, z0, z1) in [("FootLow", 2.2, FL + 0.6), ("Riser", FL + 0.6, 2.0 * FL + 1.2), ("FootHigh", 2.0 * FL + 1.2, bz)] { self.m.quad(m, at(p, z0), at(q, z0), at(q, z1), at(p, z1)) }
            }
            let n = if far { -1 } else { 2.max(count(l / 1.9)) };
            if !far {
            self.ledge("Stone", a1, b1, o, 0.1, 0.55, 0.22, true);
            self.ledge("Bronze", a1, b1, o, FL + 0.55, 0.5, 0.3, true);
            self.ledge("Bronze", a1, b1, o, 2.0 * FL + 1.0, 0.3, 0.2, true);
            }
            for q in 0..=n { if near || q % 2 == 0 { self.fin("Bronze", ai(l * q as f64 / n as f64, 0.0), d, o, 0.65, sof, 0.18, 0.26) } }
            for q in 0..n {
                let (p, q) = (ai(l * q as f64 / n as f64 + 0.18, 0.05), ai(l * (q + 1) as f64 / n as f64 - 0.18, 0.05));
                self.m.quad("Glow", at(p, FL + 1.25), at(q, FL + 1.25), at(q, 2.0 * FL + 0.85), at(p, 2.0 * FL + 0.85));
            }
            // planters between the columns
            for q in 0..m {
                let (u0, u1) = (us[q as usize] + 1.0, us[q as usize + 1] - 1.0);
                if u1 - u0 < 0.8 { continue }
                let p = af((u0 + u1) / 2.0, 0.62);
                if far { continue }
                self.ob("Bronze", p, d, o, 0.1, u1 - u0, 0.9, 0.6, "b");
                self.hedge(af(u0 + 0.1, 0.62), af(u1 - 0.1, 0.62), 0.62, 0.5, 0.8);
                if q == 0 || q == m - 1 { self.tree(p, 0.6, 4.6, 1.0) }
            }
        }
        self.belt(s, &s.flare, bz - 0.75, 1.15, 0.5, "Stone");
    }
    // ------------------------------------------------------------------ the splits
    /// tall glass hall where a split reaches the street: bronze portal, broad steps, steep glass roof running back into the split
    fn hall(&mut self, side: usize, off: f64, cb: f64, kd: f64) {
        let (d, o) = SIDE[side];
        let ew = side % 2 == 1;
        let r = if ew { self.x } else { self.y };
        let c = if ew { [0.0, off] } else { [off, 0.0] };
        let p = |u: f64, i: f64| go(c, d, u, o, r - i);
        let q3 = |u: f64, i: f64, z: f64| at(p(u, i), z);
        let (zf, pit, i0, g, bz, zo, s) = (2.6 * FL, 1.25, 0.55, 0.3, self.bz, self.zf, self.s);
        let zr = |i: f64| zf + pit * (i - i0);
        // free half width at depth i under the roof
        let hw = |i: f64| {
            let z = zr(i) + 0.4;
            let c = if z <= bz { cb } else { 1.2f64.max(cb + (1.0 - cb) * (z - bz) / (zo - bz)) };
            s / 2.0 + 0f64.max(c - i) - if c > i { g } else { 0.12 }
        };
        let mut st = vec![i0, 1.4, cb * 0.5, cb * 0.75, cb, (cb + kd) / 2.0, kd - 0.02];
        st.sort_by(|a, b| a.partial_cmp(b).unwrap());
        st.dedup();
        let nr = norm([o[0] * pit, o[1] * pit, 1.0]);
        let (near, far) = (self.m.near(), self.m.l == 2);
        if far { // roof, sides, a bronze frame with the dark front in it
            let (hp, zt) = (s / 2.0 + cb - 0.8, zf + 0.35);
            for w in [i0, cb, kd].windows(2) { let (a, b) = (w[0], w[1]); if b > a { self.m.quad("RoofFar", q3(-hw(a), a, zr(a)), q3(hw(a), a, zr(a)), q3(hw(b), b, zr(b)), q3(-hw(b), b, zr(b))) } }
            for (a, b, sg) in [(i0, cb, 1.0), (cb, i0, -1.0)] { self.m.quad_uv("Lobby", q3(sg * hw(a), a, 0.0), q3(sg * hw(b), b, 0.0), q3(sg * hw(b), b, zr(b)), q3(sg * hw(a), a, zr(a)), [[a, 0.0], [b, 0.0], [b, zr(b)], [a, zr(a)]], [9.0, zf]) }
            self.ob("Bronze", p(0.0, 0.62), d, o, 0.0, 2.0 * hp, 1.3, zt, "bk");
            let h = hp - 0.85;
            // on the front, from the ground up: steps, doors, canopy, lit transom
            for (m, i0, z0, i1, z1) in [("Stone", -0.05, 0.0, -0.05, 1.5), ("LobbyFar", -0.05, 1.5, -0.05, 3.2), ("Line", -0.6, 3.5, -0.05, 4.9), ("Riser", -0.05, 4.9, -0.05, zt - 1.0)] {
                self.m.quad(m, q3(-h, i0, z0), q3(h, i0, z0), q3(h, i1, z1), q3(-h, i1, z1));
            }
            return;
        }
        // roof: frosted glass, ribs of two sizes, bars, bronze gutter
        for w in st.windows(2) { let (a, b) = (w[0], w[1]); self.m.quad("RoofGlass", q3(-hw(a), a, zr(a)), q3(hw(a), a, zr(a)), q3(hw(b), b, zr(b)), q3(-hw(b), b, zr(b))) }
        for w in st.windows(2) { for sg in [-1.0, 1.0] { let (a, b) = (w[0], w[1]); self.bar("Bronze", q3(sg * hw(a), a, zr(a)), q3(sg * hw(b), b, zr(b)), nr, 0.3, 0.4, 0.1, "b") } }
        for q in -6..7 {
            let (u, even) = (q as f64 * 0.95, q % 2 == 0);
            let i1 = (0..(kd * 10.0) as i64).map(|x| x as f64 * 0.1).filter(|i| *i >= i0 && hw(*i) > u.abs() + 0.1).fold(0.0, f64::max);
            if i1 > i0 + 0.5 { self.bar(if even { "Line" } else { "Steel" }, q3(u, i0, zr(i0)), q3(u, i1, zr(i1)), nr, if even { 0.24 } else { 0.11 }, if even { 0.34 } else { 0.2 }, 0.0, "b") }
        }
        let mut i = i0 + 1.25;
        while i < kd - 0.4 { self.bar("Steel", q3(-hw(i), i, zr(i)), q3(hw(i), i, zr(i)), nr, 0.1, 0.16, 0.0, "b"); i += 1.25 }
        let e = kd - 0.2;
        self.bar("Bronze", q3(-hw(e), e, zr(e)), q3(hw(e), e, zr(e)), nr, 0.4, 0.6, 0.0, "b");
        // glass sides down to the paving
        for w in st.windows(2) {
            let (a, b) = (w[0], w[1].min(cb));
            if a >= cb { break }
            self.m.quad_uv("Lobby", q3(hw(a), a, 0.0), q3(hw(b), b, 0.0), q3(hw(b), b, zr(b)), q3(hw(a), a, zr(a)), [[a, 0.0], [b, 0.0], [b, zr(b)], [a, zr(a)]], [9.0, zf]);
            self.m.quad_uv("Lobby", q3(-hw(b), b, 0.0), q3(-hw(a), a, 0.0), q3(-hw(a), a, zr(a)), q3(-hw(b), b, zr(b)), [[b, 0.0], [a, 0.0], [a, zr(a)], [b, zr(b)]], [9.0, zf]);
        }
        // portal
        let (f, hp, lev, pw, zt) = (1.25, s / 2.0 + cb - 1.05, 0.45, 0.85, zf + 0.35);
        for sg in [-1.0, 1.0] {
            let u = sg * (hp - pw / 2.0 + 0.25);
            self.ob("Stone", p(u, 0.62), d, o, 0.0, pw + 0.3, 1.6, 0.75, "b");
            self.ob("Bronze", p(u, 0.62), d, o, 0.75, pw, 1.3, zt - 0.75, if near { "b" } else { "bk" });
            if !near { continue }
            self.ob("Dark", p(u, -0.02), d, o, 1.6, 0.14, 0.06, zt - 2.6, "bk");
            self.ob("Bronze", p(u, -0.2), d, o, 2.6, 0.42, 0.32, 0.12, "");
            self.ob("Glow", p(u, -0.2), d, o, 2.72, 0.3, 0.24, 1.15, "bt");
            self.ob("Bronze", p(u, -0.2), d, o, 3.87, 0.42, 0.32, 0.12, "");
        }
        let hi = hp - pw + 0.25;
        self.ob("Bronze", p(0.0, 0.62), d, o, zt - 1.25, 2.0 * hi, 1.3, 1.25, "lr");
        if near { self.ob("Dark", p(0.0, -0.02), d, o, zt - 0.72, 2.0 * hi - 0.4, 0.06, 0.14, "bk") }
        // broad steps
        for (j, i) in [0.02, 0.42, 0.82].into_iter().enumerate() { self.ob("Stone", p(0.0, (i + f + 0.1) / 2.0), d, o, 0.15 * j as f64, 2.0 * hi - 0.04, f + 0.1 - i, 0.15, "bk") }
        // glass front: doors, canopy, lit transom, tall panes in threes
        self.m.quad_uv("Lobby", q3(-hi, f, lev), q3(hi, f, lev), q3(hi, f, zt - 1.25), q3(-hi, f, zt - 1.25), [[0.0, lev], [2.0 * hi, lev], [2.0 * hi, zt], [0.0, zt]], [2.0 * hi, zt]);
        let zc = 3.5;
        self.ob("Bronze", p(0.0, 0.3), d, o, zc, 2.0 * hi, 1.75, 0.28, if near { "" } else { "bklr" });
        self.ob("Line", p(0.0, 0.3), d, o, zc + 0.28, 2.0 * hi - 0.3, 1.45, 0.1, if near { "b" } else { "bfklr" });
        let m = 2 * 2.max(count(hi / 1.05));
        for q in 0..=m {
            let (u, even) = (-hi + 2.0 * hi * q as f64 / m as f64, q % 2 == 0);
            if near || even { self.fin("Bronze", p(u, f), d, o, lev, zt - 1.25, if even { 0.2 } else { 0.1 }, if even { 0.24 } else { 0.14 }) }
            if q < m && (near || even) {
                let (x0, x1) = (u + 0.16, u + if near { 2.0 } else { 4.0 } * hi / m as f64 - 0.16);
                self.m.quad("Glow", q3(x0, f - 0.05, zc + 0.6), q3(x1, f - 0.05, zc + 0.6), q3(x1, f - 0.05, zc + 2.3), q3(x0, f - 0.05, zc + 2.3));
                if near { self.ob("Line", p(if even { x1 - 0.12 } else { x0 + 0.12 }, f - 0.12), d, o, 1.3, 0.07, 0.1, 1.1, "") }
            }
        }
        self.ob("Bronze", p(0.0, f - 0.08), d, o, zc + 2.45, 2.0 * hi, 0.2, 0.2, "lr");
    }
    /// what stands in a split behind its hall: a glass link with a planted roof; r = the split, side = the front it looks to
    fn link(&mut self, r: [f64; 4], z: f64, side: usize, kd: f64) {
        let [mut x0, mut y0, mut x1, mut y1] = r;
        let (z, s) = (round_even(z / FL) * FL, self.s);
        match side { 0 => y0 += kd, 1 => x1 -= kd, 2 => y1 -= kd, _ => x0 += kd }
        let r = if side % 2 == 0 { rect(x0 + 0.02, y0, x1 - 0.02, y1) } else { rect(x0, y0 + 0.02, x1, y1 - 0.02) };
        let (a, b, (d, o)) = (r[side], r[(side + 1) % 4], SIDE[side]);
        self.m.glass("Inner", a, b, 0.0, z, z, 0.0, 0.0, None);
        let lid: Vec<V3> = r.iter().map(|p| at(*p, z)).collect();
        self.m.poly(self.m.pick("Pave", "Pave", "Hedge"), &lid);
        let mid = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
        let mut f = self.bf + 4.0;
        while self.m.mid() && f * FL < z - FL { self.ob("Lining", mid, d, o, f * FL, s - 0.1, 0.5, 0.8, if self.m.near() { "klr" } else { "klrb" }); f += 2.0 }
        self.ob("Bronze", mid, d, o, z - 0.5, s - 0.1, 0.5, 1.4, "lr");
        self.hedge(go(mid, d, -(s / 2.0 - 0.5), o, -0.9), go(mid, d, s / 2.0 - 0.5, o, -0.9), z, 0.5, 1.4);
        let l = if side % 2 == 0 { y1 - y0 } else { x1 - x0 };
        let mut e = 2.8;
        while e < l - 1.5 { self.tree(go(mid, d, 0.0, o, -e), z, 3.6, 0.95); e += 3.0 }
    }
    // ------------------------------------------------------------------ the group
    fn group(&mut self, hh: f64) -> Info {
        let (w, d, x, y, h) = (self.w, self.d, self.x, self.y, self.s / 2.0);
        let kd = 7.5f64.min(0.3 * w.min(d));
        let (mut sl, halls, links);
        if w / d <= 1.5 {
            let (xs, ye, yw) = (-0.045 * w, -0.035 * d, 0.09 * d);
            sl = vec![
                Slab::new(self, [xs + h, -y, x, ye - h], "ooss", 0.76 * hh, 0, 1.15), Slab::new(self, [-x, -y, xs - h, yw - h], "osso", 0.86 * hh, 0, 1.15),
                Slab::new(self, [xs + h, ye + h, x, y], "soos", 0.93 * hh, 1, 1.3), Slab::new(self, [-x, yw + h, xs - h, y], "ssoo", 1.02 * hh, 0, 1.25),
            ];
            halls = vec![(0, xs), (1, ye), (2, xs), (3, yw)];
            links = vec![([xs - h, -y, xs + h, ye], 0.58, 0), ([xs - h, ye, xs + h, y], 0.6, 2), ([xs, ye - h, x, ye + h], 0.58, 1), ([-x, yw - h, xs, yw + h], 0.58, 3)];
        } else {
            let (x1, x2, ye) = (-w * 0.19, w * 0.15, -0.02 * d);
            sl = vec![
                Slab::new(self, [x2 + h, -y, x, ye - h], "ooss", 0.64 * hh, 0, 1.15), Slab::new(self, [x2 + h, ye + h, x, y], "soos", 0.80 * hh, 1, 1.2),
                Slab::new(self, [x1 + h, -y, x2 - h, y], "osos", 1.02 * hh, 1, 1.35), Slab::new(self, [-x, -y, x1 - h, y], "osoo", 0.90 * hh, 0, 1.0),
            ];
            halls = vec![(0, x1), (0, x2), (1, ye), (2, x1), (2, x2)];
            links = vec![([x1 - h, -y, x1 + h, 0.0], 0.6, 0), ([x1 - h, 0.0, x1 + h, y], 0.6, 2), ([x2 - h, -y, x2 + h, 0.0], 0.42, 0), ([x2 - h, 0.0, x2 + h, y], 0.5, 2), ([x2, ye - h, x, ye + h], 0.42, 1)];
        }
        let cb = sl.iter().map(|q| q.cb).fold(f64::MAX, f64::min);
        for q in sl.iter_mut() { q.cb = cb; self.shaft(q) }
        for (side, off) in halls { self.hall(side, off, cb, kd) }
        for (r, f, side) in links {
            // (the script lets it stand over the eaves of a deep low lot: here it stays two floors under the roofs beside it)
            let p = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(|q| match side { 0 => [q[0], q[1].max(r[1] + kd)], 1 => [q[0].min(r[2] - kd), q[1]], 2 => [q[0], q[1].min(r[3] - kd)], _ => [q[0].max(r[0] + kd), q[1]] });
            let mut z = f * hh;
            for s in &sl { for p in &p { if s.touches(*p) { z = z.min(s.roof(*p) - 2.0 * FL) } } }
            self.link(r, z, side, kd)
        }
        // paving to the lot line
        self.m.bx("Pave", -w / 2.0, -d / 2.0, 0.0, w / 2.0, d / 2.0, 0.1, self.m.pick("b", "b", "bflrk"));
        let area: f64 = sl.iter().map(|q| {
            let edge: f64 = (0..4).filter(|i| q.out[*i]).map(|i| if i % 2 == 0 { q.w } else { q.d }).sum();
            (q.w * q.d - q.c0 * q.c0) * (q.low + q.peak) / 2.0 - q.pins.len() as f64 * PF * FL * PIN * edge
        }).sum();
        Info { area: area / FL, ..Default::default() }
    }
}
