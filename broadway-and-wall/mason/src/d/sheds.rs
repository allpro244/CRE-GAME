//! GARDEN HOMES, after Condominium One, The Sea Ranch, California (Moore, Lyndon, Turnbull and Whitaker, 1965): a cluster
//! of tall narrow houses under single slope roofs that face different ways, stepping round a garden you see from above.
//! Shape 1 court, 2 row, 3 village; street 1 front gardens, 2 corner cafe, 3 stoops.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Board, Info, Lot};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// the front strip along both streets
const SET: f64 = 2.3;
/// a clerestory's height; the corner cut of the cafe, its floor, the head of its glass
const CL: f64 = 1.2;
const SC: f64 = 1.6;
const ZS: f64 = 0.15;
const ZH: f64 = 3.3;

/// A little plan, turned and moved. In a wall's frame x runs along the wall (left to right from outside) and OUT is -y.
#[derive(Clone, Copy)]
struct Fr { x: f64, y: f64, a: f64, c: f64, s: f64 }
impl Fr {
    fn new(x: f64, y: f64, a: f64) -> Fr { Fr { x, y, a, c: a.cos(), s: a.sin() } }
    fn q(&self, x: f64, y: f64) -> V2 { [self.x + self.c * x - self.s * y, self.y + self.s * x + self.c * y] }
    fn p(&self, x: f64, y: f64, z: f64) -> V3 { at(self.q(x, y), z) }
    fn inv(&self, p: V2) -> V2 { let (x, y) = (p[0] - self.x, p[1] - self.y); [self.c * x + self.s * y, -self.s * x + self.c * y] }
    fn sub(&self, x: f64, y: f64, a: f64) -> Fr { let q = self.q(x, y); Fr::new(q[0], q[1], self.a + a) }
    fn ax(&self) -> V3 { [self.c, self.s, 0.0] }
    fn ay(&self) -> V3 { [-self.s, self.c, 0.0] }
}
/// Roof: n s e w = one slope rising that way; p q u v = two offset single slopes with a clerestory between (the tall
/// part p west, q east, u south, v north), or with `gab` a plain gable whose two equal slopes meet; f = flat.
#[derive(Clone)]
struct House {
    f: Fr, x0: f64, y0: f64, x1: f64, y1: f64, lev: i64, roof: char, rise: f64, mat: &'static str, zb: f64, eave: f64,
    dm: f64, pi: f64, m: f64, gab: bool, taken: [Vec<[f64; 4]>; 4], shop: bool, fit: &'static str, cap: Option<(&'static str, usize)>,
}
impl House {
    fn two(&self) -> bool { "pquv".contains(self.roof) }
    fn hi(&self, x: f64, y: f64) -> f64 {
        let (tx, ty) = ((x - self.x0) / (self.x1 - self.x0), (y - self.y0) / (self.y1 - self.y0));
        if self.two() {
            let t = if "pq".contains(self.roof) { tx } else { ty };
            let t = if "qv".contains(self.roof) { 1.0 - t } else { t };
            return self.eave + self.pi * self.dm * if t <= self.m { t } else { 1.0 - t };
        }
        self.eave + self.rise * match self.roof { 'n' => ty, 's' => 1.0 - ty, 'e' => tx, 'w' => 1.0 - tx, _ => 0.0 }
    }
    /// the height over the nearest point of the plan
    fn hc(&self, p: V2) -> f64 { self.hi(p[0].min(self.x1).max(self.x0), p[1].min(self.y1).max(self.y0)) }
    fn top(&self) -> f64 { self.eave + self.rise }
    fn has(&self, p: V2, pad: f64) -> bool { self.x0 - pad < p[0] && p[0] < self.x1 + pad && self.y0 - pad < p[1] && p[1] < self.y1 + pad }
    fn len(&self, e: usize) -> f64 { if e % 2 == 0 { self.x1 - self.x0 } else { self.y1 - self.y0 } }
    /// the ends of wall e (0 south, 1 east, 2 north, 3 west)
    fn ends(&self, e: usize) -> (V2, V2) { let c = [[self.x0, self.y0], [self.x1, self.y0], [self.x1, self.y1], [self.x0, self.y1]]; (c[e], c[(e + 1) % 4]) }
    fn wall(&self, e: usize) -> Fr { let a = self.ends(e).0; self.f.sub(a[0], a[1], e as f64 * PI / 2.0) }
    /// the top of wall e, u metres along it
    fn ht(&self, e: usize, u: f64) -> f64 { let (a, b) = self.ends(e); let l = self.len(e); self.hi(a[0] + (b[0] - a[0]) * u / l, a[1] + (b[1] - a[1]) * u / l) }
    /// where the two slopes part on wall e: how far along, and whether the tall part comes first
    fn brk(&self, e: usize) -> Option<(f64, bool)> {
        if self.gab || !self.two() || "pq".contains(self.roof) != (e % 2 == 0) { return None }
        let left = "pu".contains(self.roof);
        let (t, l) = (if left { self.m } else { 1.0 - self.m }, self.len(e));
        Some(if e < 2 { (t * l, left) } else { ((1.0 - t) * l, !left) })
    }
    /// the middle of a gable end
    fn peak(&self, e: usize) -> Option<f64> { if self.gab && self.two() && "pq".contains(self.roof) == (e % 2 == 0) { Some(self.len(e) / 2.0) } else { None } }
    fn prof(&self, e: usize) -> Vec<V2> {
        let l = self.len(e);
        let mut p = vec![[0.0, self.ht(e, 0.0)]];
        if let Some((k, _)) = self.brk(e) { p.push([k, self.ht(e, k - 1e-4)]); p.push([k, self.ht(e, k + 1e-4)]) }
        if let Some(k) = self.peak(e) { p.push([k, self.ht(e, k)]) }
        p.push([l, self.ht(e, l)]);
        p
    }
}
/// One roof slope: its axes along, uphill and out, and the way back to the plan.
struct Slope { o: V3, x: V3, y: V3, z: V3, l: f64, t: f64, span: f64, run: f64, lo: V2, a: V2, s: V2 }
impl Slope {
    #[allow(clippy::too_many_arguments)]
    fn bx(&self, m: &mut Mesh, mat: &str, u0: f64, v0: f64, n0: f64, u1: f64, v1: f64, n1: f64, skip: &str) {
        let o = add(add(add(self.o, mul(self.x, (u0 + u1) / 2.0)), mul(self.y, (v0 + v1) / 2.0)), mul(self.z, n0));
        m.obox(mat, o, self.x, self.y, self.z, u1 - u0, v1 - v0, n1 - n0, skip)
    }
    /// house axes of a point u along and v up the slope
    fn pt(&self, u: f64, v: f64) -> V2 { let k = v * self.run / self.l; [self.lo[0] + self.a[0] * u + self.s[0] * k, self.lo[1] + self.a[1] * u + self.s[1] * k] }
}
/// What is cut in one wall: main = front door, a big window over two floors, little ones beside it; quiet = one upright
/// line on whatever stands free.
#[derive(Clone, Copy)]
struct Op { e: usize, main: bool, v: usize, flip: bool, side: char, door: bool }
fn op(e: usize, main: bool, v: usize, flip: usize, side: char, door: bool) -> Op { Op { e, main, v, flip: flip == 1, side, door } }

fn count(x: f64) -> i64 { round_even(x) as i64 }
fn rc(u0: f64, z0: f64, u1: f64, z1: f64) -> Vec<V2> { vec![[u0, z0], [u1, z0], [u1, z1], [u0, z1]] }
/// an outline grown by t
fn offset(p: &[V2], t: f64) -> Vec<V2> {
    let n = p.len();
    (0..n).map(|i| {
        let (a, b, c) = (p[(i + n - 1) % n], p[i], p[(i + 1) % n]);
        let nrm = |a: V2, b: V2| { let l = (b[0] - a[0]).hypot(b[1] - a[1]); [(b[1] - a[1]) / l, -(b[0] - a[0]) / l] };
        let (n1, n2) = (nrm(a, b), nrm(b, c));
        let k = t / (1.0 + n1[0] * n2[0] + n1[1] * n2[1]);
        [b[0] + (n1[0] + n2[0]) * k, b[1] + (n1[1] + n2[1]) * k]
    }).collect()
}

struct B<'a> {
    m: &'a mut Mesh, r: Rand, w: f64, d: f64, n: i64, gr: u8, zb: f64, big: bool,
    hs: Vec<House>, cnt: usize, gates: [Vec<V2>; 2], steps: Vec<V2>, bare: bool, vast: bool, /** seen from nearer, so the levels keep more */ small: bool, /** the next houses have gables */ gab: bool, /** one storey: the brick base is a good part of the wall, so it stays far off */ low: bool, /** a large lot has larger houses and gardens rather than ever more of them */ wide: f64, area: f64, doors: Vec<V2>, boards: Vec<Board>,
}
type Plan = Vec<(usize, Vec<Op>)>;

impl B<'_> {
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, f: Fr, mat: &str, x0: f64, y0: f64, z0: f64, x1: f64, y1: f64, z1: f64, skip: &str) {
        self.m.obox(mat, f.p((x0 + x1) / 2.0, (y0 + y1) / 2.0, z0), f.ax(), f.ay(), [0.0, 0.0, 1.0], x1 - x0, y1 - y0, z1 - z0, skip)
    }
    fn prism(&mut self, f: Fr, mat: &str, pts: &[V2], z0: f64, z1: f64) { let p: Vec<V2> = pts.iter().map(|q| f.q(q[0], q[1])).collect(); self.m.prism(mat, &p, z0, z1, Some(mat), None) }
    #[allow(clippy::too_many_arguments)]
    fn house(&mut self, f: Fr, b: [f64; 4], lev: i64, roof: char, rise: f64, mat: &'static str, eave: Option<f64>) -> usize {
        let mat = if self.m.l < 2 { mat } else if mat == "Wall2" { "WallF2" } else { "WallF" }; // far off the shadows of the battens are in the colour
        let mut h = House { f, x0: b[0], y0: b[1], x1: b[2], y1: b[3], lev, roof, rise, mat, zb: self.zb, eave: self.zb + (lev - 1) as f64 * FL + eave.unwrap_or(2.75), dm: 0.0, pi: 0.0, m: 0.0, gab: self.gab, taken: Default::default(), shop: false, fit: "light", cap: None };
        if h.two() {
            h.dm = if "pq".contains(roof) { b[2] - b[0] } else { b[3] - b[1] };
            h.pi = if h.dm < 6.0 { 0.8 } else if h.dm < 8.0 { 0.68 } else { 0.55 };
            h.m = (0.5 + 0.5 * CL / (h.pi * h.dm)).min(0.68);
            if h.gab { h.pi = if h.dm < 6.0 { 0.95 } else if h.dm < 8.0 { 0.82 } else { 0.68 }; h.m = 0.5 }
            h.rise = h.pi * h.m * h.dm;
        }
        self.hs.push(h);
        self.hs.len() - 1
    }
    fn solid(&self, p: V2, z: f64, skip: Option<usize>, pad: f64) -> bool {
        self.hs.iter().enumerate().any(|(i, h)| { if Some(i) == skip { return false } let q = h.f.inv(p); h.has(q, pad) && z < h.hc(q) + 0.35 })
    }
    fn inlot(&self, p: V2, k: f64) -> bool { let (x, y) = (self.w / 2.0 - k, self.d / 2.0 - k); -x <= p[0] && p[0] <= x && -y <= p[1] && p[1] <= y }

    // ------------------------------------------------------------ planting and furniture
    /// A round plant of k sides. The same random numbers at every level; further off, fewer sides, and nothing small.
    fn blob(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64, mat: &str, k: usize) {
        let a0 = self.r.random() * 6.0;
        let mut rs: Vec<Vec<V3>> = vec![];
        for (t, q) in [(0.0, 0.55), (0.38, 1.0), (0.75, 0.72)] {
            rs.push((0..k).map(|i| {
                let a = a0 + t + 2.0 * PI * i as f64 / k as f64;
                let u = x + a.cos() * r * q * (0.9 + 0.2 * self.r.random());
                [u, y + a.sin() * r * q * (0.9 + 0.2 * self.r.random()), z + h * t]
            }).collect());
        }
        let l = self.m.l;
        if self.bare || (l == 1 && r < if self.small { 0.2 } else { 0.36 }) || (l == 2 && r < if self.small { 0.42 } else { 0.7 }) { return }
        let full = self.small && r > 0.9; // a tree is large on a small lot: it keeps its roundness
        let (n, h) = (if l == 0 { if self.vast && r < 1.2 { k.min(5) } else { k } } else if (l == 1 && r > 0.7) || full { 6 } else { 4 }, if l == 0 || r > 0.7 { h } else { h * 0.9 });
        if (l == 2 && !full) || (l == 1 && r < 0.7) || (self.vast && r < 0.7) { rs.pop(); }
        if n < k { for q in &mut rs { *q = (0..n).map(|i| q[i * k / n]).collect() } }
        for w in rs.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, w[0][i], w[0][j], w[1][j], w[1][i]) } }
        let top = &rs[rs.len() - 1];
        for i in 0..n { self.m.poly(mat, &[top[i], top[(i + 1) % n], [x, y, z + h]]) }
    }
    /// the random numbers of a six-sided plant that is left out
    fn r_skip(&mut self) { let was = std::mem::replace(&mut self.bare, true); self.blob(0.0, 0.0, 0.0, 0.1, 0.1, "Leaf", 6); self.bare = was }
    fn shrub(&mut self, p: V2, r: f64, z: f64, mat: Option<&'static str>) {
        if !self.inlot(p, 0.15) { return }
        let mat = match mat { Some(m) => m, None => *self.r.choice(&["Leaf", "Leaf", "Leaf2"]) };
        self.blob(p[0], p[1], z, r, r * 1.5, mat, 6)
    }
    fn flowers(&mut self, p: V2) {
        if !self.inlot(p, 0.3) { return }
        let z = 0.14;
        self.blob(p[0], p[1], z, 0.34, 0.34, "Leaf", 5);
        let a = self.r.random() * 6.0;
        if self.m.l > 0 { return }
        for i in 0..if self.vast { 3 } else { 5 } {
            let t = a + i as f64 * 1.26;
            let (q, h) = ([p[0] + t.cos() * 0.22, p[1] + t.sin() * 0.22], z + 0.34 + 0.05 * (i % 2) as f64);
            let b: Vec<V3> = (0..3).map(|k| { let t = k as f64 * 2.094; [q[0] + t.cos() * 0.1, q[1] + t.sin() * 0.1, h] }).collect();
            for k in 0..3 { let j = (k + 1) % 3; self.m.poly("Bloom", &[b[k], b[j], at(q, h + 0.13)]); self.m.poly("Bloom", &[b[j], b[k], at(q, h - 0.13)]) }
        }
    }
    fn tree(&mut self, p: V2, r: f64, h: f64, mat: &str) -> bool {
        if !self.inlot(p, r * 0.75) { return false }
        for a in 0..8 { let t = a as f64 * PI / 4.0; if self.solid([p[0] + t.cos() * r * 0.95, p[1] + t.sin() * r * 0.95], h * 0.6, None, 0.0) { return false } }
        let (x, y) = (p[0], p[1]);
        self.m.bx("Wood", x - 0.13, y - 0.13, 0.1, x + 0.13, y + 0.13, h * 0.5, "b");
        self.blob(x, y, h * 0.36, r, h * 0.62, mat, 8);
        let a = self.r.random() * 6.0;
        self.blob(x + a.cos() * r * 0.5, y + a.sin() * r * 0.5, h * 0.33, r * 0.62, h * 0.4, mat, 7);
        true
    }
    /// a street tree in its kerbed bed
    fn pit(&mut self, p: V2, r: f64, h: f64) -> bool {
        if !self.tree(p, r, h, "Leaf") { return false }
        let k = 0.62;
        self.m.bx("Step", p[0] - k, p[1] - k, 0.1, p[0] + k, p[1] + k, 0.42, "b");
        if self.m.l < 2 { self.m.bx("Hedge", p[0] - k + 0.12, p[1] - k + 0.12, 0.42, p[0] + k - 0.12, p[1] + k - 0.12, 0.62, "b") } else { let k = k - 0.1; self.m.quad("Hedge", [p[0] - k, p[1] - k, 0.6], [p[0] + k, p[1] - k, 0.6], [p[0] + k, p[1] + k, 0.6], [p[0] - k, p[1] + k, 0.6]) }
        true
    }
    fn planter(&mut self, f: Fr, x: f64, y: f64, w: f64, d: f64, z: f64) {
        let h = 0.5;
        self.bx(f, "Pave", x - w / 2.0, y - d / 2.0, z, x + w / 2.0, y + d / 2.0, z + h, "b");
        let n = ((w / 0.45) as i64).max(1);
        for i in 0..n { let q = f.q(x - w / 2.0 + (i as f64 + 0.5) * w / n as f64, y); self.blob(q[0], q[1], z + h - 0.08, (d * 0.6).min(0.32), 0.5, if i % 2 == 1 { "Leaf2" } else { "Leaf" }, 6) }
        if !self.m.near() { self.bx(f, "Leaf", x - w / 2.0 + 0.05, y - d / 2.0 + 0.05, z + h, x + w / 2.0 - 0.05, y + d / 2.0 - 0.05, z + h + 0.3, "b"); if self.m.l == 2 { self.patch(f, "Leaf", x, y, w - 0.1, d + 0.1, z + h + 0.15) } }
    }
    /// a level patch: what is left of small things further off
    fn patch(&mut self, f: Fr, mat: &str, x: f64, y: f64, w: f64, d: f64, z: f64) {
        let (a, b) = (w / 2.0, d / 2.0);
        self.m.quad(mat, f.p(x - a, y - b, z), f.p(x + a, y - b, z), f.p(x + a, y + b, z), f.p(x - a, y + b, z));
    }
    /// the back, if it has one, is on the +y side
    fn bench(&mut self, f: Fr, x: f64, y: f64, w: f64, back: bool) {
        if !self.m.near() { self.patch(f, "Wood", x, y + if back { 0.1 } else { 0.0 }, w, 0.6, 0.6); return }
        let (z, a) = (0.1, [-w / 2.0 + 0.2, w / 2.0 - 0.2]);
        for u in a { self.bx(f, "Pave", x + u - 0.08, y - 0.2, z, x + u + 0.08, y + 0.2, z + 0.4, "b") }
        for v in [-0.17, 0.0, 0.17] { self.bx(f, "Wood", x - w / 2.0, y + v - 0.07, z + 0.4, x + w / 2.0, y + v + 0.07, z + 0.47, "") }
        if !back { return }
        for k in [0.62, 0.8] { self.bx(f, "Wood", x - w / 2.0, y + 0.22, z + k, x + w / 2.0, y + 0.28, z + k + 0.13, "") }
        for u in a { self.bx(f, "Frame", x + u - 0.04, y + 0.28, z + 0.2, x + u + 0.04, y + 0.34, z + 0.95, "b") }
    }
    fn table(&mut self, f: Fr, x: f64, y: f64, z: f64) {
        if self.m.l == 2 { self.patch(f, "Step", x, y, 1.9, 0.75, z + 0.5); return }
        if !self.m.near() { self.patch(f, "Wood", x, y, 0.78, 0.78, z + 0.76); for s in [-0.8, 0.8] { self.patch(f, "Accent", x + s, y, 0.45, 0.45, z + 0.6) } return }
        self.bx(f, "Frame", x - 0.05, y - 0.05, z, x + 0.05, y + 0.05, z + 0.7, "b");
        self.bx(f, "Pave", x - 0.22, y - 0.22, z, x + 0.22, y + 0.22, z + 0.06, "b");
        let p: Vec<V2> = (0..8).map(|i| { let t = i as f64 * PI / 4.0; [x + t.cos() * 0.42, y + t.sin() * 0.42] }).collect();
        self.prism(f, "Wood", &p, z + 0.7, z + 0.76);
        for s in [-1.0, 1.0] {
            let c = x + s * 0.75;
            self.bx(f, "Accent", c - 0.2, y - 0.2, z + 0.42, c + 0.2, y + 0.2, z + 0.48, "");
            self.bx(f, "Accent", c + s * 0.17 - 0.03, y - 0.2, z + 0.48, c + s * 0.17 + 0.03, y + 0.2, z + 0.92, "b");
            for q in [-0.16, 0.16] { self.bx(f, "Frame", c - 0.17, y + q - 0.025, z, c + 0.17, y + q + 0.025, z + 0.42, "b") }
        }
    }
    /// stands along x
    fn bike(&mut self, f: Fr, x: f64, y: f64, col: &str) {
        if !self.m.near() { return }
        let z = 0.1;
        for c in [-0.52, 0.52] { for i in 0..10 {
            let (a, b) = (2.0 * PI * i as f64 / 10.0, 2.0 * PI * (i + 1) as f64 / 10.0);
            let mut p: Vec<V3> = vec![];
            for t in [-0.025, 0.025] { for (q, r) in [(a, 0.34), (b, 0.34), (b, 0.27), (a, 0.27)] { p.push(f.p(x + c + q.cos() * r, y + t, z + 0.34 + q.sin() * r)) } }
            self.m.quad("Solar", p[0], p[1], p[2], p[3]);
            self.m.quad("Solar", p[7], p[6], p[5], p[4]);
            self.m.quad("Solar", p[0], p[4], p[5], p[1]);
        } }
        for (a, b) in [([-0.52, 0.34], [-0.18, 0.85]), ([-0.18, 0.85], [-0.08, 0.3]), ([-0.08, 0.3], [0.38, 0.82]), ([-0.15, 0.78], [0.36, 0.84]), ([-0.52, 0.34], [-0.08, 0.3]), ([0.52, 0.34], [0.36, 1.0])] {
            let (p, q) = (f.p(x + a[0], y, z + a[1]), f.p(x + b[0], y, z + b[1]));
            let d = norm(sub(q, p));
            self.m.obox(col, p, cross(f.ay(), d), f.ay(), d, 0.05, 0.05, (b[0] - a[0]).hypot(b[1] - a[1]), "");
        }
        self.bx(f, "Wood", x - 0.32, y - 0.07, z + 0.87, x - 0.06, y + 0.07, z + 0.93, "");
        self.bx(f, "Solar", x + 0.3, y - 0.26, z + 1.0, x + 0.35, y + 0.26, z + 1.05, "");
    }
    fn lamp(&mut self, f: Fr, x: f64, z: f64) { self.bx(f, "Frame", x - 0.09, -0.24, z, x + 0.09, 0.0, z + 0.08, ""); self.bx(f, "Edge", x - 0.07, -0.22, z - 0.24, x + 0.07, -0.06, z, "") }
    /// a board railing between two points
    fn rail(&mut self, a: V2, b: V2, z: f64) {
        let (l, h) = ((b[0] - a[0]).hypot(b[1] - a[1]), 1.0);
        let r = Fr::new(a[0], a[1], (b[1] - a[1]).atan2(b[0] - a[0]));
        if self.m.l == 2 { self.bx(r, "Wood", 0.0, -0.03, z + 0.05, l, 0.03, z + h + 0.07, "blr"); return }
        let n = count(l / 1.4).max(1);
        for i in 0..=n { let u = (l * i as f64 / n as f64).max(0.05).min(l - 0.05); self.bx(r, "Frame", u - 0.05, -0.05, z, u + 0.05, 0.05, z + h, "b") }
        for (a, b) in [(0.12, 0.42), (0.5, 0.8)] { self.bx(r, "Wood", 0.1, -0.02, z + a, l - 0.1, 0.02, z + b, "") }
        if self.m.near() { self.bx(r, "Frame", 0.0, -0.07, z + h, l, 0.07, z + h + 0.07, "") } else { self.bx(r, "Frame", 0.0, -0.05, z + h - 0.14, l, 0.05, z + h + 0.07, "b") }
    }
    /// a low garden fence of upright boards with a hedge behind it; the street is on the right going a to b
    fn pickets(&mut self, a: V2, b: V2) {
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        if l < 0.5 { return }
        let r = Fr::new(a[0], a[1], (b[1] - a[1]).atan2(b[0] - a[0]));
        self.bx(r, "Pave", 0.0, 0.03, 0.08, l, 0.3, 0.26, "b");
        self.bx(r, "Fence", 0.02, 0.13, 0.26, l - 0.02, 0.18, 0.98, if self.m.l == 2 { "blr" } else { "b" });
        let k = if self.m.near() { count(l / 0.42).max(2) } else { 0 };
        for i in 0..k { let u = (i as f64 + 0.5) * l / k as f64; self.bx(r, "Fence", u - 0.12, 0.08, 0.3, u + 0.12, 0.13, 0.98, "bk") }
        if self.m.near() { self.bx(r, "Fence", 0.0, 0.05, 0.98, l, 0.24, 1.05, "") }
        else { self.m.quad("Fence", r.p(0.0, 0.05, 1.02), r.p(l, 0.05, 1.02), r.p(l, 0.24, 1.02), r.p(0.0, 0.24, 1.02)) }
        let n = ((l / 0.75) as i64).max(1);
        let one = !(self.m.near() || (self.small && self.m.mid()));
        self.bare = one; // further off the hedge is one box
        for i in 0..n { let q = r.q((i as f64 + 0.5) * l / n as f64, 0.68); self.shrub(q, 0.36 + 0.1 * (i % 2) as f64, 0.14, Some(if i % 3 != 0 { "Leaf" } else { "Leaf2" })) }
        self.bare = false;
        if one { self.bx(r, "Hedge", 0.1, 0.4, 0.1, l - 0.1, 0.95, 0.68, if self.m.l == 2 { "bflr" } else { "bf" }) }
    }
    /// two gate piers and a low leaf standing open
    fn gate(&mut self, a: V2, b: V2) {
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        let r = Fr::new(a[0], a[1], (b[1] - a[1]).atan2(b[0] - a[0]));
        if self.m.l == 2 { // each pier a little stouter, or it is too thin to be drawn there, and its cap a flat top
            for u in [0.0, l] {
                self.bx(r, "Brick", u - 0.28, -0.03, 0.08, u + 0.28, 0.54, 1.3, "bt");
                self.m.quad("Edge", r.p(u - 0.28, -0.03, 1.3), r.p(u + 0.28, -0.03, 1.3), r.p(u + 0.28, 0.54, 1.3), r.p(u - 0.28, 0.54, 1.3));
            }
            return
        }
        for u in [0.0, l] { self.bx(r, "Brick", u - 0.17, 0.02, 0.08, u + 0.17, 0.36, 1.25, if self.m.near() { "b" } else { "bt" }); self.bx(r, "Edge", u - 0.22, -0.03, 1.25, u + 0.22, 0.41, 1.36, self.m.pick("", "blrk", "bflrk")) }
        if self.m.mid() { self.bx(r, "Accent", 0.22, 0.34, 0.2, 0.28, l * 0.9, 1.05, "") }
    }
    fn fence(&mut self, a: V2, b: V2, h: f64) {
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        if l < 0.6 { return }
        let r = Fr::new(a[0], a[1], (b[1] - a[1]).atan2(b[0] - a[0]));
        let n = count(l / 2.4).max(1);
        self.bx(r, "Wood", 0.0, -0.03, 0.1, l, 0.03, h, self.m.pick("b", "bt", "bltr"));
        if self.m.near() { self.bx(r, "Edge", 0.0, -0.08, h, l, 0.08, h + 0.07, "") }
        else { self.m.quad("Edge", r.p(0.0, -0.1, h + 0.05), r.p(l, -0.1, h + 0.05), r.p(l, 0.1, h + 0.05), r.p(0.0, 0.1, h + 0.05)) }
        for i in 0..=n { let u = (l * i as f64 / n as f64).max(0.07).min(l - 0.07); self.bx(r, "Wood", u - 0.07, -0.07, 0.1, u + 0.07, 0.07, h, "b") }
    }

    // ------------------------------------------------------------ openings
    /// A window in a deep box on the wall: p is its outline (along, height), o0 how far out the wall stands here.
    #[allow(clippy::too_many_arguments)]
    fn window(&mut self, r: Fr, p: &[V2], deep: f64, t: f64, frame: &str, bars: &[f64], hbars: &[f64], o0: f64) {
        let q = |p: V2, o: f64| r.p(p[0], -(o0 + o), p[1]);
        let (o, n) = (offset(p, t), p.len());
        let lo = |k: usize| p.iter().fold(f64::INFINITY, |a, b| a.min(b[k]));
        let hi = |k: usize| p.iter().fold(f64::NEG_INFINITY, |a, b| a.max(b[k]));
        let (u0, u1, z0, z1) = (lo(0), hi(0), lo(1), hi(1));
        if self.m.l == 2 {
            // far off: one flat frame leaning from the box's sill to the wall above it, which from above covers what the
            // box covers, and a smaller pane on it (sill, cheek and lid hide the rest)
            let (zb, zt) = (z0 - t, z1 + t);
            let lean = |p: V2, k: f64| q(p, deep * (zt - p[1]) / (zt - zb) + k);
            let g: Vec<V3> = o.iter().map(|a| lean(*a, 0.05)).collect();
            let fm = if frame == "Frame" { "Frame2" } else { frame };
            self.m.poly(fm, &g);
            // on a small lot a window is large beside the whole: there the lean has its two cheeks
            if self.small {
                for (u, right) in [(u0 - t, false), (u1 + t, true)] {
                    let e = o.iter().filter(|c| (c[0] - u).abs() < 0.05).fold(zb + 0.5, |h, c| h.max(c[1]));
                    let mut g = [q([u, zb], 0.0), lean([u, zb], 0.05), lean([u, e], 0.05), q([u, e], 0.0)];
                    if right { g.reverse() }
                    self.m.poly(fm, &g);
                }
            }
            let (up, side, mid) = (0.9 * deep.min((z1 - z0) * 0.2), if self.small { 0.4 } else { 0.35 } * deep.min((u1 - u0) * 0.4), (u0 + u1) / 2.0);
            let (side, up) = (side.min((u1 - u0) * 0.3), up.min((z1 - z0) * 0.25));
            let pane: Vec<V2> = p.iter().map(|a| [if a[0] < mid { a[0] + side } else { a[0] - side }, if a[1] < z0 + 1e-6 { z0 + up } else { a[1] - up }]).collect();
            let g: Vec<V3> = pane.iter().map(|a| lean(*a, 0.1)).collect();
            self.m.poly_uv("Glass", &g, &pane, [u1 - u0, z1]);
            if u1 - u0 > if self.small { 1.5 } else { 1.9 } && (1..3).contains(&bars.len()) { // the glazing bars as one, as wide as all of them
                let (c, w, top) = (mid, 0.07 * bars.len() as f64 + 0.02, (pane[2][1] + pane[3][1]) / 2.0 - 0.05);
                self.m.quad(fm, lean([c - w, z0 + up], 0.15), lean([c + w, z0 + up], 0.15), lean([c + w, top], 0.15), lean([c - w, top], 0.15));
            }
            for &h in hbars { if h > z0 + 0.6 && h < pane[2][1].min(pane[3][1]) { self.m.quad(fm, lean([u0, h - 0.2], 0.2), lean([u1, h - 0.2], 0.2), lean([u1, h + 0.2], 0.2), lean([u0, h + 0.2], 0.2)) } }
            return;
        }
        let g: Vec<V3> = p.iter().map(|a| q(*a, 0.08)).collect();
        self.m.poly_uv("Glass", &g, p, [u1 - u0, z1]);
        for i in 0..n {
            let (j, under, head) = ((i + 1) % n, o[i][0] < o[(i + 1) % n][0] - 1e-6, o[i][0] > o[(i + 1) % n][0] + 1e-6);
            self.m.quad(frame, q(o[i], deep), q(o[j], deep), q(p[j], deep), q(p[i], deep));
            // what nobody sees from above goes first: the inside of the head, the outside of the sill
            if self.m.near() || !head { self.m.quad(frame, q(p[i], deep), q(p[j], deep), q(p[j], 0.08), q(p[i], 0.08)) }
            if self.m.near() || !under { self.m.quad(frame, q(o[i], 0.0), q(o[j], 0.0), q(o[j], deep), q(o[i], deep)) }
        }
        for &x in bars {
            let mut zt = z0;
            for i in 0..n { let (a, b) = (p[i], p[(i + 1) % n]); if a[0] > b[0] + 1e-6 && b[0] - 1e-6 <= x && x <= a[0] + 1e-6 { zt = zt.max(b[1] + (a[1] - b[1]) * (x - b[0]) / (a[0] - b[0])) } }
            if !self.m.near() { let k = 0.18; self.m.quad(frame, q([x - 0.08, z0], k), q([x + 0.08, z0], k), q([x + 0.08, zt], k), q([x - 0.08, zt], k)); continue }
            self.bx(r, frame, x - 0.05, -(o0 + 0.2), z0, x + 0.05, -(o0 + 0.09), zt - 0.03, "bkt");
        }
        for &h in hbars { self.bx(r, frame, u0, -(o0 + 0.24), h - 0.18, u1, -(o0 + 0.085), h + 0.18, if self.m.near() { "lrk" } else { "lrkb" }) }
    }
    #[allow(clippy::too_many_arguments)]
    fn clear(&self, h: usize, r: Fr, u0: f64, u1: f64, z0: f64, z1: f64, far: f64) -> bool {
        for u in [u0 - 0.15, (u0 + u1) / 2.0, u1 + 0.15] { for z in [z0, z1] { for o in [0.3, far] {
            let q = r.q(u, -o);
            if self.solid(q, z, Some(h), 0.0) || !self.inlot(q, -1.5) { return false }
        } } }
        true
    }
    /// a timber saddlebag: a room standing out of the wall under its own little roof
    fn bay(&mut self, h: usize, r: Fr, u0: f64, u1: f64, z0: f64, z1: f64) {
        let (out, m) = (0.8, match self.hs[h].mat { "Wall2" => "Wall", "Wall" => "Wall2", "WallF2" => "WallF", _ => "WallF2" });
        self.bx(r, m, u0, -out, z0, u1, 0.0, z1, "kt");
        let (a, b, c, d) = (r.p(u0 - 0.12, -out - 0.14, z1 - 0.05), r.p(u1 + 0.12, -out - 0.14, z1 - 0.05), r.p(u1 + 0.12, 0.0, z1 + 0.6), r.p(u0 - 0.12, 0.0, z1 + 0.6));
        let (up, dn) = (|p: V3| [p[0], p[1], p[2] + 0.012], |p: V3| [p[0], p[1], p[2] - 0.14]);
        self.m.quad("Roof", up(a), up(b), up(c), up(d));
        for (a, b) in [(a, b), (b, c), (d, a)] { self.m.quad("Edge", dn(a), dn(b), up(b), up(a)) }
        if self.m.near() { self.m.quad("Edge", dn(d), dn(c), dn(b), dn(a)) }
        self.bx(r, "Gut", u0 - 0.12, -0.09, z1 + 0.56, u1 + 0.12, 0.0, z1 + 0.78, "bk");
        self.m.poly(m, &[r.p(u1, -out, z1 - 0.2), r.p(u1, 0.0, z1 - 0.2), r.p(u1, 0.0, z1 + 0.45)]);
        self.m.poly(m, &[r.p(u0, 0.0, z1 - 0.2), r.p(u0, -out, z1 - 0.2), r.p(u0, 0.0, z1 + 0.45)]);
        for u in [u0 + 0.25, u1 - 0.25] { self.bx(r, "Edge", u - 0.07, -out + 0.08, z0 - 0.32, u + 0.07, 0.0, z0, "k") }
        let mid = [(u0 + u1) / 2.0];
        self.window(r, &rc(u0 + 0.32, z0 + 0.5, u1 - 0.32, z1 - 0.28), 0.16, 0.13, "Frame", if u1 - u0 > 2.0 { &mid } else { &[] }, &[], out);
    }
    /// Door, surround, light, and the way up to it. side: S or E a street, C the garden court.
    fn entry(&mut self, h: usize, r: Fr, u: f64, side: char) {
        let (z, w) = (self.hs[h].zb, 1.1);
        self.steps.push(r.q(u, -0.9));
        if self.m.l == 2 { // far off: the surround and the door on it
            for (mt, a, o, h) in [("Frame2", w / 2.0 + 0.24, 0.12, 2.5), ("Accent", w / 2.0 - 0.04, 0.24, 2.2)] { self.m.quad(mt, r.p(u - a, -o, z), r.p(u + a, -o, z), r.p(u + a, -o, z + h), r.p(u - a, -o, z + h)) }
        } else { self.bx(r, "Accent", u - w / 2.0, -0.1, z, u + w / 2.0, -0.02, z + 2.25, "bk") }
        if self.m.near() { self.m.quad_uv("Glass", r.p(u - 0.3, -0.115, z + 1.35), r.p(u + 0.3, -0.115, z + 1.35), r.p(u + 0.3, -0.115, z + 2.0), r.p(u - 0.3, -0.115, z + 2.0), [[0.2, 1.0], [0.8, 1.0], [0.8, 1.6], [0.2, 1.6]], [3.0, 9.0]) }
        self.bx(r, "Edge", u + 0.36, -0.17, z + 1.0, u + 0.42, -0.1, z + 1.16, "k");
        for a in [-1.0, 1.0] { let c = u + a * (w / 2.0 + 0.1); self.bx(r, "Frame", c - 0.1, -0.34, z, c + 0.1, 0.0, z + 2.25, "bk") }
        self.bx(r, "Frame", u - w / 2.0 - 0.2, -0.34, z + 2.25, u + w / 2.0 + 0.2, 0.0, z + 2.45, "k");
        // a small single slope roof on two arms
        let p = [r.p(u - 0.95, -1.25, z + 2.5), r.p(u + 0.95, -1.25, z + 2.5), r.p(u + 0.95, 0.0, z + 3.0), r.p(u - 0.95, 0.0, z + 3.0)];
        let up = |p: V3| [p[0], p[1], p[2] + 0.13];
        self.m.quad("Roof", up(p[0]), up(p[1]), up(p[2]), up(p[3]));
        if self.m.near() { self.m.quad("Edge", p[3], p[2], p[1], p[0]) }
        for (a, b) in [(0, 1), (1, 2), (3, 0)] { if self.m.mid() { self.m.quad("Edge", p[a], p[b], up(p[b]), up(p[a])) } }
        self.lamp(r, u + w / 2.0 + 0.42, z + 1.95);
        let out;
        if self.gr == 3 && z > 0.8 {
            let (k, tr, ld, sw) = (5, 0.29, 0.62, 1.0);
            let rs = (z - 0.1) / k as f64;
            self.bx(r, "Pave", u - sw, -ld, 0.1, u + sw, 0.0, z, "bk");
            let e = ld + tr * (k - 1) as f64;
            let steps = self.m.near() || (self.small && self.m.mid());
            if !steps { // the flight as one slope
                let (a, b) = (-ld, -e);
                self.m.quad(if self.m.l == 2 { "Step" } else { "Pave" }, r.p(u - sw, b, 0.1 + rs), r.p(u + sw, b, 0.1 + rs), r.p(u + sw, a, z), r.p(u - sw, a, z));
            }
            for i in 1..if steps { k } else { 1 } { let i = i as f64; self.bx(r, "Pave", u - sw, -(ld + tr * i), 0.1, u + sw, -(ld + tr * (i - 1.0)), z - rs * i, "bk") }
            for a in [-1.0, 1.0] {
                let c = u + a * (sw + 0.14);
                if self.m.l == 2 { self.r_skip(); continue }
                self.bx(r, "Brick", c - 0.14, -(ld + 0.05), 0.0, c + 0.14, 0.0, z + 0.32, "bk");
                self.bx(r, "Edge", c - 0.18, -(ld + 0.09), z + 0.32, c + 0.18, 0.0, z + 0.4, "k");
                self.bx(r, "Brick", c - 0.14, -e, 0.0, c + 0.14, -(ld + 0.05), 0.72, "b");
                self.bx(r, "Edge", c - 0.18, -e - 0.04, 0.72, c + 0.18, -(ld + 0.09), 0.8, "b");
                let q = r.q(c, -(e - 0.24));
                self.bx(r, "Brick", c - 0.17, -(e - 0.05), 0.8, c + 0.17, -(e - 0.45), 1.02, "b");
                self.blob(q[0], q[1], 1.0, 0.25, 0.5, if a > 0.0 { "Leaf2" } else { "Leaf" }, 6);
            }
            out = e;
        } else {
            self.bx(r, "Pave", u - 1.0, -1.15, 0.0, u + 1.0, 0.0, z - 0.02, "bk");
            self.bx(r, "Pave", u - 1.0, -1.45, 0.0, u + 1.0, -1.15, (z + 0.12) / 2.0, "bk");
            out = 1.45;
            for a in [-1.0, 1.0] { let c = u + a * 0.83; let t = if self.small && self.m.l == 1 { 0.102 } else { 0.07 }; self.bx(r, "Edge", c - t, -1.06 - t, z - 0.02, c + t, -1.06 + t, z + 2.56, "b"); if self.m.near() { self.bx(r, "Pave", c - 0.12, -1.14, z - 0.02, c + 0.12, -0.92, z + 0.18, "b") } }
        }
        if side == 'C' { return }
        let q = r.q(u, 0.0);
        let far = if side == 'S' { q[1] + self.d / 2.0 } else { self.w / 2.0 - q[0] };
        let (a, b) = (r.q(u - 0.75, -out + 0.1), r.q(u + 0.75, -out + 0.1));
        let (c, e) = if side == 'S' { ([b[0], -self.d / 2.0 + 0.05], [a[0], -self.d / 2.0 + 0.05]) } else { ([self.w / 2.0 - 0.05, b[1]], [self.w / 2.0 - 0.05, a[1]]) };
        if far > out + 0.05 && self.gr != 3 { if self.m.near() { self.m.prism("Pave", &[e, c, b, a], 0.08, 0.19, Some("Pave"), None) } else { self.m.quad("Pave", at(e, 0.22), at(c, 0.22), at(b, 0.22), at(a, 0.22)) } }
        if side == 'S' { self.gates[0].push([e[0], c[0]]) } else { self.gates[1].push([e[1], c[1]]) }
        self.doors.push(q);
    }

    // ------------------------------------------------------------ one house
    fn shell(&mut self, hi: usize) {
        let h = self.hs[hi].clone();
        let pit = if self.vast { 1.35 } else if self.big { 0.95 } else { 0.72 };
        for e in 0..4 {
            let (r, l, pr, sh) = (h.wall(e), h.len(e), h.prof(e), h.shop && e < 2);
            // the low part hidden behind a neighbour: begin the wall where it comes free
            let mut free = f64::INFINITY;
            for u in [0.03, 0.12 * l, 0.5 * l, 0.88 * l, l - 0.03] { free = free.min(self.behind(hi, r.q(u, -0.12)).unwrap_or(0.0)) }
            let mut z0 = (free - 1.6).max(0.0);
            if z0 >= pr.iter().fold(0.0, |a, p| p[1].max(a)) { continue }
            if pr.iter().fold(f64::INFINITY, |a, p| p[1].min(a)) <= z0 { z0 = 0.0 }
            if sh { z0 = 3.4 }
            let mut p = vec![[0.0, z0], [l, z0]];
            p.extend(pr.iter().rev());
            let g: Vec<V3> = p.iter().map(|q| r.p(q[0], 0.0, q[1])).collect();
            self.m.poly_uv(h.mat, &g, &p, [0.0; 2]);
            let n = (l / pit) as i64;
            for i in 0..if self.m.near() { n + 1 } else { 0 } {
                let u = 0.11 + (l - 0.22) * i as f64 / n.max(1) as f64;
                let b = self.behind(hi, r.q(u, -0.1)).map_or(z0, |z| z0.max(z - 0.2));
                let t = h.ht(e, u - 0.05).min(h.ht(e, u + 0.05));
                if t - b < 0.5 { continue }
                let (w, o) = if i == 0 || i == n { (0.115, 0.085) } else { (0.045, 0.05) };
                self.bx(r, h.mat, u - w, -o, b, u + w, 0.0, t - 0.02, "bkt");
            }
            if z0 == 0.0 && free < 1.0 && (self.m.mid() || self.small || self.low) { self.bx(r, "Brick", -0.1, -0.12, 0.0, l + 0.1, 0.0, h.zb - 0.1, if self.m.l == 2 { "bk" } else { "bkt" }); self.bx(r, "Edge", -0.12, -0.14, h.zb - 0.1, l + 0.12, 0.0, h.zb - 0.05, "bk") }
        }
        if h.two() && !h.gab { // the clerestory between the two slopes
            let (w, d) = (h.x1 - h.x0, h.y1 - h.y0);
            let (r, l) = match h.roof { 'p' => (h.f.sub(h.x0 + h.m * w, h.y0, PI / 2.0), d), 'q' => (h.f.sub(h.x1 - h.m * w, h.y1, 3.0 * PI / 2.0), d), 'u' => (h.f.sub(h.x1, h.y0 + h.m * d, PI), w), _ => (h.f.sub(h.x0, h.y1 - h.m * d, 0.0), w) };
            let (a, b) = (h.eave + h.pi * h.dm * (1.0 - h.m), h.top());
            self.m.poly(h.mat, &[r.p(0.0, 0.0, a), r.p(l, 0.0, a), r.p(l, 0.0, b), r.p(0.0, 0.0, b)]);
            let n = count((l - 0.9) / 1.25).max(2);
            let bars: Vec<f64> = (1..n).map(|i| 0.45 + (l - 0.9) * i as f64 / n as f64).collect();
            self.window(r, &rc(0.45, a + 0.52, l - 0.45, b - 0.14), 0.14, 0.1, "Frame", &bars, &[], 0.0);
        }
        self.roof(hi);
    }
    /// how high the tallest neighbour stands over a plan point, if one does
    fn behind(&self, skip: usize, p: V2) -> Option<f64> {
        let mut z = None;
        for (i, g) in self.hs.iter().enumerate() { if i == skip { continue } let q = g.f.inv(p); if g.has(q, 0.0) { z = Some(g.hi(q[0], q[1]).max(z.unwrap_or(f64::NEG_INFINITY))) } }
        z
    }
    /// is the plan point (house axes) inside a taller neighbour
    fn over(&self, h: usize, p: V2, k: f64) -> bool { let g = &self.hs[h]; let z = g.hc(p) + k; self.behind(h, g.f.q(p[0], p[1])).is_some_and(|t| t > z) }
    /// One roof slope: lo = the plan point at its low left corner, s = the way uphill. Finds the taller walls round it and
    /// turns up a flashing there.
    #[allow(clippy::too_many_arguments)]
    fn plane(&mut self, hi: usize, s: V2, lo: V2, run: f64, span: f64, rise: f64, ridge: bool) -> Slope {
        let h = &self.hs[hi];
        let gab = h.gab && h.two();
        let (a, l) = ([s[1], -s[0]], run.hypot(rise));
        let f = h.f;
        let w3 = |d: V3| [f.c * d[0] - f.s * d[1], f.s * d[0] + f.c * d[1], d[2]];
        let (x, y) = (w3([a[0], a[1], 0.0]), w3([s[0] * run / l, s[1] * run / l, rise / l]));
        let t = 0.24;
        let p = Slope { o: f.p(lo[0], lo[1], h.eave), x, y, z: cross(x, y), l, t, span, run, lo, a, s };
        let touch = |at: &dyn Fn(f64) -> V2, len: f64| {
            let (n, mut out) = (32, Vec::<V2>::new());
            for i in 0..n {
                if !self.over(hi, at((i as f64 + 0.5) * len / n as f64), 0.25) { continue }
                let (q0, q1) = (i as f64 * len / n as f64, (i + 1) as f64 * len / n as f64);
                match out.last_mut() { Some(q) if (q[1] - q0).abs() < 1e-6 => q[1] = q1, _ => out.push([q0, q1]) }
            }
            out.retain(|q| q[1] - q[0] > 0.3);
            out
        };
        let far = self.m.l == 2;
        let touch = |at: &dyn Fn(f64) -> V2, len: f64| if far { vec![] } else { touch(at, len) };
        let low = touch(&|c| p.pt(c, -0.15), span);
        let high = if gab { vec![] } else if ridge { touch(&|c| p.pt(c, l + 0.15), span) } else { vec![[0.0, span]] };
        let (left, right) = (touch(&|c| p.pt(-0.15, c), l), touch(&|c| p.pt(span + 0.15, c), l));
        let whole = ridge || self.small || gab;
        let (ov, m) = (0.24, &mut *self.m);
        let v1 = l + if gab { t * rise / run } else if ridge { ov } else { 0.0 }; // the tops of two equal slopes meet over the ridge
        let ridge = ridge && !gab;
        if m.l > 0 { // the verges as a border round one flat sheet
            p.bx(m, "Edge", -ov, -ov, 0.0, span + ov, v1, t + 0.05, if self.small { "" } else if ridge { "b" } else { "bk" });
            p.bx(m, "Roof2", -ov + 0.2, -ov + 0.12, t, span + ov - 0.2, v1 - if ridge { 0.2 } else { 0.0 }, t + if far { 0.12 } else { 0.08 }, if whole { "bflr" } else { "bflrk" });
            if far { return p }
        } else {
            p.bx(m, "Edge", -ov, -ov, 0.0, span + ov, v1, t, "t");
            p.bx(m, "Roof", -ov, -ov, t, span + ov, v1, t + 0.001, "bflrk");
        }
        let n = count(span / if self.big { 0.9 } else { 0.62 }).max(2);
        for i in 1..if m.near() { n } else { 1 } { let u = span * i as f64 / n as f64; p.bx(m, "Roof", u - 0.035, if low.iter().any(|q| q[0] <= u && u <= q[1]) { 0.42 } else { -ov }, t, u + 0.035, v1 - 0.2, t + 0.1, "bfk") }
        if m.near() { for u in [-ov, span + ov - 0.2] { p.bx(m, "Edge", u, -ov, t, u + 0.2, v1, t + 0.12, "bk") } }
        if ridge && m.near() { p.bx(m, "Edge", -ov + 0.2, v1 - 0.2, t, span + ov - 0.2, v1, t + 0.12, "blr") }
        let side = if m.near() { "b" } else { "blr" };
        for q in &low { p.bx(m, "Gut", q[0], -0.01, t, q[1], 0.07, t + 0.26, side); p.bx(m, "Gut", q[0], 0.07, t + 0.012, q[1], 0.34, t + 0.02, "blrfk"); p.bx(m, "Edge", q[0] + 0.015, 0.34, t, q[1] - 0.015, if m.near() { 0.42 } else { 0.55 }, t + 0.13, if m.near() { "b" } else { "bflrk" }) }
        for q in &high { p.bx(m, "Gut", q[0], l - 0.1, t, q[1], l + 0.01, t + 0.22, side) }
        for q in &left { p.bx(m, "Gut", -0.01, q[0], t, 0.09, q[1], t + 0.22, if m.near() { "b" } else { "bfk" }) }
        for q in &right { p.bx(m, "Gut", span - 0.09, q[0], t, span + 0.01, q[1], t + 0.22, if m.near() { "b" } else { "bfk" }) }
        let (end, mut c) = (span + ov + 0.02, -ov - 0.02);
        for q in low.iter().chain([&[end, 0.0]]) {
            if q[0] - c > 0.3 { p.bx(m, "Edge", c, -ov - 0.13, t - 0.16, q[0], -ov, t + 0.03, "k") }
            c = if q[1] < span - 0.05 { q[1] } else { end };
        }
        p
    }
    fn rooflight(&mut self, p: &Slope, u: f64, v: f64, w: f64, l: f64) {
        let (m, t, a, b) = (&mut *self.m, p.t, w / 2.0, l / 2.0);
        if m.l > 0 {
            p.bx(m, "Edge", u - a, v - b, t, u + a, v + b, t + 0.2, if m.l == 2 { "bflrk" } else { "b" });
            p.bx(m, "Glass", u - a + 0.13, v - b + 0.13, t + 0.17, u + a - 0.13, v + b - 0.13, t + if m.l == 2 { 0.27 } else { 0.24 }, "bflrk");
            return;
        }
        p.bx(m, "Edge", u - a, v - b, t, u + a, v + b, t + 0.2, "bt");
        for (u0, v0, u1, v1) in [(-a, -b, a, -b + 0.13), (-a, b - 0.13, a, b), (-a, -b + 0.13, -a + 0.13, b - 0.13), (a - 0.13, -b + 0.13, a, b - 0.13)] { p.bx(m, "Edge", u + u0, v + v0, t + 0.2, u + u1, v + v1, t + 0.201, "bflrk") }
        p.bx(m, "Glass", u - a + 0.13, v - b + 0.13, t + 0.17, u + a - 0.13, v + b - 0.13, t + 0.19, "bflrk");
    }
    fn roof(&mut self, hi: usize) {
        let h = &self.hs[hi];
        let (x0, y0, x1, y1, r, rise, fit, m, dm, pi) = (h.x0, h.y0, h.x1, h.y1, h.roof, h.rise, h.fit, h.m, h.dm, h.pi);
        let (w, d) = (x1 - x0, y1 - y0);
        let way = |r: char| -> (V2, V2) { match r { 'n' => ([0.0, 1.0], [x0, y0]), 's' => ([0.0, -1.0], [x1, y1]), 'e' => ([1.0, 0.0], [x0, y1]), _ => ([-1.0, 0.0], [x1, y0]) } };
        if r == 'f' { return }
        if !h.two() {
            let (s, lo) = way(r);
            let ns = r == 'n' || r == 's';
            let p = self.plane(hi, s, lo, if ns { d } else { w }, if ns { w } else { d }, rise, true);
            self.fitout(hi, p, fit, true);
            return;
        }
        let (a, b) = match r { 'p' => ('e', 'w'), 'q' => ('w', 'e'), 'u' => ('n', 's'), _ => ('s', 'n') };
        let sp = if r == 'u' || r == 'v' { w } else { d };
        let (s, lo) = way(a);
        let p = self.plane(hi, s, lo, m * dm, sp, pi * m * dm, true);
        self.fitout(hi, p, fit, true);
        let (s, lo) = way(b);
        let p = self.plane(hi, s, lo, (1.0 - m) * dm, sp, pi * (1.0 - m) * dm, false);
        self.fitout(hi, p, "light", false);
        if self.hs[hi].gab { // the capping on the ridge
            let (r, z) = (if sp == d { self.hs[hi].f.sub((x0 + x1) / 2.0, y0, PI / 2.0) } else { self.hs[hi].f.sub(x0, (y0 + y1) / 2.0, 0.0) }, self.hs[hi].top() + 0.24 * (1.0 + pi * pi).sqrt());
            let (k, b) = if self.m.l == 2 && !self.small { (0.3, 0.3) } else { (0.17, 0.17 * pi + 0.03) };
            if self.m.l == 2 && self.small { // a box this thin leaves by itself: two strips along the ridge instead
                let (q, zr, zl) = (0.2, z + 0.21, z + 0.21 - 0.2 * pi);
                self.m.quad("Edge", r.p(-0.25, -q, zl), r.p(sp + 0.25, -q, zl), r.p(sp + 0.25, 0.0, zr), r.p(-0.25, 0.0, zr));
                self.m.quad("Edge", r.p(-0.25, 0.0, zr), r.p(sp + 0.25, 0.0, zr), r.p(sp + 0.25, q, zl), r.p(-0.25, q, zl));
            } else { self.bx(r, "Edge", -0.25, -k, z - b, sp + 0.25, k, z + 0.1, if self.m.l == 2 { "b" } else { "" }) }
        }
    }
    /// is this piece of a slope free: half a metre from every wall, verge and other piece
    fn vacant(&self, hi: usize, p: &Slope, used: &[[f64; 4]], b: [f64; 4]) -> bool {
        let k = 0.5;
        if b[0] < k || b[1] < k || b[2] > p.span - k || b[3] > p.l - k { return false }
        if used.iter().any(|q| b[2] + k > q[0] && b[0] - k < q[2] && b[3] + k > q[1] && b[1] - k < q[3]) { return false }
        !(0..25).any(|n| { let (i, j) = ((n / 5) as f64, (n % 5) as f64); self.over(hi, p.pt(b[0] - k + (b[2] - b[0] + 2.0 * k) * i / 4.0, b[1] - k + (b[3] - b[1] + 2.0 * k) * j / 4.0), 0.05) })
    }
    fn spot(&self, hi: usize, p: &Slope, used: &mut Vec<[f64; 4]>, w: f64, l: f64, cs: &[V2]) -> Option<V2> {
        for c in cs {
            let u = (p.span * c[0]).max(w / 2.0 + 0.55).min(p.span - w / 2.0 - 0.55);
            let v = (p.l * c[1]).max(l / 2.0 + 0.55).min(p.l - l / 2.0 - 0.55);
            let b = [u - w / 2.0, v - l / 2.0, u + w / 2.0, v + l / 2.0];
            if self.vacant(hi, p, used, b) { used.push(b); return Some([u, v]) }
        }
        None
    }
    /// roof furniture: chimney or flue or lantern, then sun panels or roof windows
    fn fitout(&mut self, hi: usize, p: Slope, fit: &'static str, cap: bool) {
        let (h, t, l, span) = (self.hs[hi].clone(), p.t, p.l, p.span);
        let mut used: Vec<[f64; 4]> = vec![];
        let mut fit = fit;
        if let Some((mut kind, k)) = h.cap.filter(|_| cap) {
            let dims = |k: &str| match k { "stack" => (1.0, 1.2), "flue" => (0.5, 0.5), _ => (1.5, 1.5) };
            let d = dims(kind);
            let mut q = self.spot(hi, &p, &mut used, d.0, d.1, &[[0.24, 0.8], [0.76, 0.8], [0.24, 0.5], [0.76, 0.5], [0.5, 0.8], [0.5, 0.5], [0.24, 0.25], [0.76, 0.25]]);
            if q.is_none() && kind != "flue" { kind = "flue"; q = self.spot(hi, &p, &mut used, 0.5, 0.5, &[[0.24, 0.8], [0.76, 0.8], [0.24, 0.5], [0.76, 0.5], [0.5, 0.5]]) }
            if let Some(q) = q {
                let c = p.pt(q[0], q[1]);
                let (r, z, along) = (h.f.sub(c[0], c[1], 0.0), h.hi(c[0], c[1]) + t, "nsuv".contains(h.roof));
                match kind {
                    "stack" => {
                        let e = [1.55, 2.0][k % 2];
                        let (a, b) = if along { (0.38, 0.52) } else { (0.52, 0.38) };
                        if self.m.near() { p.bx(self.m, "Gut", q[0] - 0.5, q[1] - 0.7, t, q[0] + 0.5, q[1] + 0.7, t + 0.1, "b") }
                        self.bx(r, "Brick", -a, -b, z - 0.6, a, b, z + e, "b");
                        self.bx(r, if self.m.l == 2 { "Step" } else { "Edge" }, -a - 0.09, -b - 0.09, z + e, a + 0.09, b + 0.09, z + e + 0.14, "b");
                        self.bx(r, "Gut", -a + 0.17, -b + 0.17, z + e + if self.m.l == 2 { 0.0 } else { 0.14 }, a - 0.17, b - 0.17, z + e + 0.4, if self.m.l == 2 { "bflrk" } else { "b" });
                    }
                    "flue" => {
                        let e = [1.15, 1.6, 1.35][k % 3];
                        p.bx(self.m, "Gut", q[0] - 0.3, q[1] - 0.3, t, q[0] + 0.3, q[1] + 0.3, t + 0.1, "b");
                        self.prism(r, "Gut", &ngon(0.0, 0.0, 0.15, self.m.pick(8, 5, 4), 0.0), z - 0.3, z + e);
                        let ring: Vec<V2> = ngon(0.0, 0.0, 0.25, self.m.pick(8, 5, 4), 0.0).iter().map(|p| r.q(p[0], p[1])).collect();
                        self.m.prism("Gut", &ring, z + e + 0.08, z + e + 0.2, Some("Gut"), Some("Gut"));
                        self.bx(r, "Gut", -0.05, -0.05, z + e, 0.05, 0.05, z + e + 0.08, "b");
                    }
                    _ => { // a little lantern room: glass on the downhill side, its own flat lid
                        let (u0, u1, v0, v1) = (q[0] - 0.6, q[0] + 0.6, q[1] - 0.6, q[1] + 0.6);
                        let (p0, p1, lo, up) = (p.pt(u0, v0), p.pt(u1, v1), p.pt(q[0], v0), p.pt(q[0], v1));
                        let (zl, zh) = (h.hi(lo[0], lo[1]) + t, h.hi(up[0], up[1]) + t);
                        let zt = zh + [0.45, 0.7][k % 2];
                        let (xa, xb, ya, yb) = (p0[0].min(p1[0]), p0[0].max(p1[0]), p0[1].min(p1[1]), p0[1].max(p1[1]));
                        self.bx(h.f, h.mat, xa, ya, zl - 0.4, xb, yb, zt, "bt");
                        self.bx(h.f, "Edge", xa - 0.14, ya - 0.14, zt, xb + 0.14, yb + 0.14, zt + 0.13, "");
                        self.bx(h.f, "Roof", xa - 0.02, ya - 0.02, zt + 0.13, xb + 0.02, yb + 0.02, zt + 0.17, "b");
                        let (c0, c1) = (p.pt(u0, v0), p.pt(u1, v0));
                        let (a, b) = (h.f.q(c0[0], c0[1]), h.f.q(c1[0], c1[1]));
                        self.window(Fr::new(a[0], a[1], (b[1] - a[1]).atan2(b[0] - a[0])), &rc(0.16, zl + 0.3, 1.04, zt - 0.16), 0.1, 0.09, "Frame", &[], &[], 0.0);
                    }
                }
            }
        }
        if fit == "sun" {
            let mut c: Vec<(usize, usize)> = (2..7).flat_map(|i| (1..4).map(move |j| (i, j))).collect();
            let key = |q: &(usize, usize)| -(q.0 as f64) * q.1 as f64 - 0.1 * q.1 as f64;
            c.sort_by(|a, b| key(a).partial_cmp(&key(b)).unwrap());
            let mut best = None;
            'all: for (nu, nv) in c {
                let (w, b) = (nu as f64 * 1.05, nv as f64 * 1.65);
                if w > span - 1.1 || b > l - 1.1 { continue }
                for fu in [0.5, 0.25, 0.75, 0.0, 1.0] { for fv in [0.5, 0.8, 0.2, 1.0, 0.0] {
                    let (u0, v0) = (0.55 + (span - 1.1 - w) * fu, 0.55 + (l - 1.1 - b) * fv);
                    if self.vacant(hi, &p, &used, [u0, v0, u0 + w, v0 + b]) { best = Some((u0, v0, nu, nv)); break 'all }
                } }
            }
            match best {
                Some((u0, v0, nu, nv)) if nu * nv >= 4 => {
                    used.push([u0, v0, u0 + nu as f64 * 1.05, v0 + nv as f64 * 1.65]);
                    if !self.m.near() { p.bx(self.m, "Solar", u0 + 0.05, v0 + 0.05, t + 0.12, u0 + nu as f64 * 1.05 - 0.05, v0 + nv as f64 * 1.65 - 0.05, t + 0.2, "bflrk") }
                    else { for i in 0..nu { for j in 0..nv { let (a, b) = (u0 + i as f64 * 1.05, v0 + j as f64 * 1.65); p.bx(self.m, "Solar", a + 0.05, b + 0.05, t + 0.12, a + 1.0, b + 1.6, t + 0.18, "b") } } }
                }
                _ => fit = "two",
            }
        }
        if fit == "long" {
            let w = (span * 0.62).min(span - 1.2);
            match self.spot(hi, &p, &mut used, w, 1.1, &[[0.5, 0.66], [0.5, 0.4]]) { Some(q) => self.rooflight(&p, q[0], q[1], w, 1.1), None => fit = "two" }
        }
        if fit == "two" || fit == "light" {
            let b = (l * 0.4).min(1.7);
            let cs = [vec![[0.27, 0.5], [0.3, 0.3], [0.27, 0.75]], vec![[0.73, 0.5], [0.7, 0.3], [0.73, 0.75]]];
            for mut c in cs.into_iter().take(if fit == "two" { 2 } else { 1 }) {
                if fit == "light" { c.extend([[0.5, 0.5], [0.73, 0.5]]) }
                if let Some(q) = self.spot(hi, &p, &mut used, 1.0, b, &c) { self.rooflight(&p, q[0], q[1], 1.0, b) }
            }
        }
    }
    /// a downpipe in every inner corner where one house steps past the next
    fn pipes(&mut self) {
        if !self.m.near() { return }
        let mut put: Vec<(Fr, f64, f64, f64)> = vec![];
        for h in self.hs.iter().filter(|h| h.roof != 'f') { for x in [h.x0, h.x1] { for y in [h.y0, h.y1] {
            let q4 = [[-1.0, -1.0], [-1.0, 1.0], [1.0, -1.0], [1.0, 1.0]];
            let open: Vec<V2> = q4.into_iter().filter(|q| !self.solid(h.f.q(x + q[0] * 0.3, y + q[1] * 0.3), 1.0, None, 0.0)).collect();
            if open.len() != 1 { continue }
            let mut z = 9e9f64;
            for g in &self.hs { for q in q4 { let a = g.f.inv(h.f.q(x + q[0] * 0.05, y + q[1] * 0.05)); if q != open[0] && g.has(a, 0.0) { z = z.min(g.hi(a[0], a[1])) } } }
            if 3.6 < z && z < 99.0 { put.push((h.f, x + open[0][0] * 0.17, y + open[0][1] * 0.17, z)) }
        } } }
        for (f, a, b, z) in put { self.bx(f, "Gut", a - 0.065, b - 0.065, 0.1, a + 0.065, b + 0.065, z - 0.05, "b"); self.bx(f, "Gut", a - 0.13, b - 0.13, z - 0.35, a + 0.13, b + 0.13, z - 0.02, "") }
    }

    // ------------------------------------------------------------ where the windows and doors go
    /// The two upright lines a wall is drawn on: middle and width of the big one, middle of the small one (if there is
    /// room), of the door, and the small one's width.
    fn lines(&self, h: usize, e: usize, mut flip: bool) -> (f64, f64, Option<f64>, f64, f64) {
        let (h, wb) = (&self.hs[h], 1.1);
        let l = h.len(e);
        let (mut a, mut b, mut wa);
        if let Some((ub, left)) = h.brk(e) {
            let ub = if left { ub } else { l - ub };
            wa = (ub - 0.92).min(3.0); a = (0.56 + ub - 0.36) / 2.0; b = ((ub + l) / 2.0 + 0.1).min(l - 0.56 - wb / 2.0);
            wa = wa.min(2.0 * (b - wb / 2.0 - 0.72 - a)); flip = !left;
        } else {
            b = (l * 0.79).min(l - 0.56 - wb / 2.0);
            wa = (l * 0.42).max(1.8).min(3.0).min(b - wb / 2.0 - 0.72 - 0.56);
            a = (l * 0.32).max(0.56 + wa / 2.0).min(b - wb / 2.0 - 0.72 - wa / 2.0);
        }
        let nob = wa < 1.45;
        if nob { wa = (l - 1.3).min(2.0); a = l / 2.0 }
        if flip { a = l - a; b = l - b }
        (a, wa, if nob { None } else { Some(b) }, if !nob { b } else if !flip { l - 1.18 } else { 1.18 }, wb)
    }
    fn gridbays(&self, h: usize, e: usize) -> Vec<V2> {
        let h = &self.hs[h];
        let (l, sh) = (h.len(e), h.shop && e < 2);
        let (a, b) = if !sh { (0.3, l - 0.3) } else if e == 1 { (SC + 0.2, l - 0.3) } else { (0.3, l - SC - 0.2) };
        let n = count((b - a) / 2.75).max(2);
        let bw = (b - a) / n as f64;
        let w = if !sh { (bw - 1.1).min(1.6) } else { bw - 0.75 };
        let mut out: Vec<V2> = (0..n).map(|i| [a + (i as f64 + 0.5) * bw, w]).collect();
        if sh { if e == 1 { out.insert(0, [1.1, 0.95]) } else { out.push([l - 1.1, 0.95]) } }
        out
    }
    fn shopbays(&self, h: usize, e: usize) -> Vec<V2> {
        let l = self.hs[h].len(e);
        if l > 7.6 { let b = self.gridbays(h, e); let b = if e == 1 { &b[1..] } else { &b[..b.len() - 1] }; return b.iter().map(|q| [q[0] - q[1] / 2.0, q[0] + q[1] / 2.0]).collect() }
        let (a, wa, ..) = self.lines(h, e, e == 1);
        vec![[(a - wa / 2.0).max(if e == 0 { 0.35 } else { SC + 0.3 }), (a + wa / 2.0).min(if e == 0 { l - SC - 0.3 } else { l - 0.35 })]]
    }
    /// A window if there is room for it: z1 = a flat head there, otherwise its head is cut to the roof, at most mx tall.
    #[allow(clippy::too_many_arguments)]
    fn put(&mut self, hi: usize, e: usize, mut u0: f64, mut u1: f64, z0: f64, z1: Option<f64>, mx: f64, far: f64, hbars: &[f64]) -> bool {
        let h = &self.hs[hi];
        let (r, l) = (h.wall(e), h.len(e));
        let cap = |u: f64| h.ht(e, u) - 0.55;
        let zt = z1.unwrap_or_else(|| (z0 + mx).min(cap(u0).max(cap(u1))));
        // four tenths of a metre of wall between any two frames, and none across the break in the roof
        for &[p0, p1, q0, q1] in &h.taken[e] { if zt + 0.35 > q0 && z0 - 0.35 < q1 && u1 + 0.71 > p0 && u0 - 0.71 < p1 { if p0 + p1 > u0 + u1 { u1 = u1.min(p0 - 0.72) } else { u0 = u0.max(p1 + 0.72) } } }
        if let Some((k, _)) = h.brk(e) { if zt > h.ht(e, k - 0.01).min(h.ht(e, k + 0.01)) - 0.5 && u0 - 0.35 < k && k < u1 + 0.35 { if u0 + u1 < 2.0 * k { u1 = k - 0.36 } else { u0 = k + 0.36 } } }
        u0 = u0.max(0.56); u1 = u1.min(l - 0.56);
        if u1 - u0 < 0.8 { return false }
        let (a, b) = ((z0 + mx).min(cap(u0)), (z0 + mx).min(cap(u1)));
        let peak = h.peak(e).filter(|k| z1.is_none() && u0 + 0.3 < *k && *k < u1 - 0.3).map(|k| [k, (z0 + mx).min(cap(k) - 0.1)]).filter(|q| q[1] > a.max(b) + 0.15);
        let mut p = match z1 { Some(z) => rc(u0, z0, u1, z.min(a).min(b)), None => vec![[u0, z0], [u1, z0], [u1, b], [u0, a]] };
        let (zz, mut zx) = (p[2][1].min(p[3][1]), p[2][1].max(p[3][1]));
        if let Some(q) = peak { p.insert(3, q); zx = q[1] }
        if zz - z0 < 0.75 || !self.clear(hi, r, u0, u1, z0, zz, far) { return false }
        let w = u1 - u0;
        let bars = if 1.5 < w && w < 2.7 { vec![u0 + w * 0.36] } else if w >= 2.7 { vec![u0 + w / 3.0, u0 + 2.0 * w / 3.0] } else { vec![] };
        let hb: Vec<f64> = hbars.iter().copied().filter(|q| *q < zz - 0.4).collect();
        self.hs[hi].taken[e].push([u0, u1, z0, zx]);
        self.window(r, &p, 0.42, 0.16, "Frame", &bars, &hb, 0.0);
        true
    }
    fn openings(&mut self, hi: usize, o: Op) {
        let Op { e, mut main, mut v, mut flip, side, mut door } = o;
        let h = self.hs[hi].clone();
        let (r, l, f0, n, shop, k) = (h.wall(e), h.len(e), h.zb, h.lev, h.shop && e < 2, h.brk(e));
        let z = |f: i64| f0 + f as f64 * FL;
        if shop { flip = e == 1; door = false; if v == 1 { v = 0 } }
        if l < 2.6 { door = false }
        if !main {
            if l > 4.0 && self.clear(hi, r, 0.5, l - 0.5, f0 + 0.9, f0 + 2.6, 0.9) { main = true; door = false }
            else {
                for u in [0.5 * l, 0.3 * l, 0.7 * l, 0.84 * l, 0.16 * l] {
                    let mut got = self.put(hi, e, u - 0.75, u + 0.75, z(n - 1) + 0.65, None, 3.0, 0.8, &[]);
                    if !got && n > 1 { got = self.put(hi, e, u - 0.6, u + 0.6, z(n - 1) + 1.3, None, 2.4, 0.8, &[]) }
                    if got { for q in (0..n - 1).rev() { self.put(hi, e, u - 0.75, u + 0.75, z(q) + 0.65, Some(z(q) + 2.5), 9.0, 0.8, &[]); } break }
                }
                return;
            }
        }
        let _ = main;
        let bars = |a: i64| -> Vec<f64> { (a..n).map(|q| z(q) - 0.1).collect() };
        if let Some(k) = h.peak(e).filter(|_| n > 1) { // a gable: one great window under the ridge, the others in line below it
            let near = |s: &Self, flip: bool| { let q = r.q(s.lines(hi, e, flip).3, -0.9); s.steps.iter().any(|t| (t[0] - q[0]).hypot(t[1] - q[1]) < 3.3) };
            if door && near(self, flip) { if near(self, !flip) { door = false } else { flip = !flip } }
            let (a, wa, _, bd, _) = self.lines(hi, e, flip);
            let w = (l * 0.44).clamp(1.5, 3.3).min(l - 2.0) / 2.0;
            if door && self.clear(hi, r, bd - 0.7, bd + 0.7, f0 + 0.2, f0 + 2.3, 1.6) {
                self.hs[hi].taken[e].push([bd - 0.6, bd + 0.6, f0 - 0.5, f0 + 2.35]); self.entry(hi, r, bd, side);
                self.put(hi, e, a - wa / 2.0, a + wa / 2.0, f0 + 0.65, Some(f0 + 2.5), 9.0, 1.1, &[]);
            } else if !shop { self.put(hi, e, k - w, k + w, f0 + 0.65, Some(f0 + 2.5), 9.0, 1.1, &[]); }
            let f = if v == 0 && n > 2 { n - 2 } else { n - 1 };
            for q in 1..f { self.put(hi, e, k - w, k + w, z(q) + 0.65, Some(z(q) + 2.5), 9.0, 1.1, &[]); }
            if !self.put(hi, e, k - w, k + w, z(f) + 0.65, None, FL * (n - f) as f64 + 1.2, 1.1, &bars(f + 1)) { self.put(hi, e, k - 0.7, k + 0.7, z(n - 1) + 0.65, None, 3.4, 0.6, &[]); }
            return;
        }
        if l > 7.6 && !door { // a long end wall: even bays, one of them a tall stair window
            let cs = self.gridbays(hi, e);
            let ti = (if shop { 2 } else { 1 }).min(cs.len() - 1);
            for (i, c) in cs.iter().enumerate() {
                let (c, mut w) = (c[0], c[1].min(1.6));
                if n == 2 && i == ti && !shop { w = (w + 0.75).min(2.4) }
                let (u0, u1) = (c - w / 2.0, c + w / 2.0);
                if !shop { self.put(hi, e, u0, u1, f0 + 0.65, Some(f0 + 2.5), 9.0, 1.1, &[]); }
                if i == ti && n > 1 { self.put(hi, e, u0, u1, z(1) + 0.65, None, 9.0, 1.1, &bars(2)); continue }
                for q in 1..n {
                    if n > 2 && (q + i as i64 - ti as i64).rem_euclid(2) == 0 { continue } // the small windows step from floor to floor, wall between them
                    if q < n - 1 { self.put(hi, e, u0, u1, z(q) + 0.65, Some(z(q) + 2.5), 9.0, 1.1, &[]); } else { self.put(hi, e, u0, u1, z(q) + 0.65, None, 2.9, 1.1, &[]); }
                }
            }
            return;
        }
        // no two doors, and no door and stair, share their steps: draw the wall the other way round, or leave the door out
        let near = |s: &Self, flip: bool| { let q = r.q(s.lines(hi, e, flip).3, -0.9); s.steps.iter().any(|t| (t[0] - q[0]).hypot(t[1] - q[1]) < 3.3) };
        if door && near(self, flip) { if near(self, !flip) { door = false } else { flip = !flip } }
        let (a, wa, b, bd, wb) = self.lines(hi, e, flip);
        let (a0, a1) = (a - wa / 2.0, a + wa / 2.0);
        let bb = b.map(|b| (b - wb / 2.0, b + wb / 2.0));
        let flat = |s: &mut Self, u: (f64, f64), q: i64| s.put(hi, e, u.0, u.1, z(q) + 0.65, Some(z(q) + 2.5), 9.0, 1.1, &[]);
        let tall = |s: &mut Self, u: (f64, f64), q: i64, mx: f64, hb: &[f64]| s.put(hi, e, u.0, u.1, z(q) + 0.65, None, mx, 1.1, hb);
        if !shop {
            if door && self.clear(hi, r, bd - 0.7, bd + 0.7, f0 + 0.2, f0 + 2.3, 1.6) { self.hs[hi].taken[e].push([bd - 0.6, bd + 0.6, f0 - 0.5, f0 + 2.35]); self.entry(hi, r, bd, side) }
            else if let Some(b) = bb { flat(self, b, 0); }
            if n > 1 { flat(self, (a0, a1), 0); } else { tall(self, (a0, a1), 0, 3.6, &[]); }
        }
        if n == 1 { return }
        if v == 1 { // a saddlebag room, and a tall slot
            let (mut lo, mut up) = ((a0 - 0.32).max(0.53), (a1 + 0.32).min(l - 0.53));
            if let Some(b) = b { if b > a { up = up.min(b - wb / 2.0 - 0.69) } else { lo = lo.max(b + wb / 2.0 + 0.69) } }
            let z1 = z(1) + 2.3;
            let ok = up - lo > 1.75 && z1 + 0.8 < h.ht(e, lo).min(h.ht(e, up)) - 0.3 && self.clear(hi, r, lo - 0.1, up + 0.1, z(1) + 0.2, z(1) + 3.1, 1.5) && self.inlot(r.q((lo + up) / 2.0, -0.95), -0.45);
            if ok { self.hs[hi].taken[e].push([lo - 0.12, up + 0.12, z(1) - 0.4, z1 + 0.8]); self.bay(hi, r, lo, up, z(1) - 0.02, z1) }
            else if n > 2 { flat(self, (a0, a1), 1); } else { tall(self, (a0, a1), 1, 5.0, &[]); }
            for q in 2..n { if q == n - 1 { tall(self, (a0, a1), q, 4.2, &[]); } else { flat(self, (a0, a1), q); } }
            if let Some(b) = bb { tall(self, b, 1, FL * (n - 1) as f64 - 0.6, &bars(2)); }
        } else if v == 2 && k.is_none() { // one broad window under the roof
            let (lo, up) = bb.map_or((a0, a1), |b| (a0.min(b.0), a1.max(b.1)));
            for q in 1..n - 1 { flat(self, (a0, a1), q); }
            if !tall(self, (lo, up), n - 1, 3.4, &[]) { self.put(hi, e, a0, a1, z(n - 1) + 0.65, Some(z(n - 1) + 2.4), 9.0, 1.1, &[]); }
        } else { // a tall window through the upper floors
            let f = if n > 2 { (n - 2).max(1) } else { 1 };
            tall(self, (a0, a1), f, FL * (n - f) as f64 + 0.6, &bars(f + 1));
            for q in 1..f { flat(self, (a0, a1), q); }
            if let Some(b) = bb { let mut q = 1 + (n - 2).rem_euclid(2); while q < n { flat(self, b, q); q += 2 } }
        }
    }

    // ------------------------------------------------------------ the corner cafe
    fn shopfront(&mut self, hi: usize) {
        let h = self.hs[hi].clone();
        let (f, x0, y0, x1, y1, dp) = (h.f, h.x0, h.y0, h.x1, h.y1, 1.25);
        // the lit room behind the open windows
        let c = ZH - 0.05;
        let mut fq = |mat: &str, p: [V3; 4]| { let g = p.map(|q| f.p(q[0], q[1], q[2])); self.m.quad(mat, g[0], g[1], g[2], g[3]) };
        fq("Lamp", [[x0 + 0.1, y0 + dp, ZS], [x1 - dp, y0 + dp, ZS], [x1 - dp, y0 + dp, c], [x0 + 0.1, y0 + dp, c]]);
        fq("Lamp", [[x1 - dp, y0 + dp, ZS], [x1 - dp, y1 - 0.1, ZS], [x1 - dp, y1 - 0.1, c], [x1 - dp, y0 + dp, c]]);
        fq("Lamp", [[x0 + 0.16, y0, ZS], [x0 + 0.16, y0 + dp, ZS], [x0 + 0.16, y0 + dp, c], [x0 + 0.16, y0, c]]);
        fq("Lamp", [[x1 - dp, y1 - 0.1, ZS], [x1, y1 - 0.1, ZS], [x1, y1 - 0.1, c], [x1 - dp, y1 - 0.1, c]]);
        for a in [[x0 + 0.1, y0 + 0.1, x1 - 0.1, y0 + dp], [x1 - dp, y0 + dp, x1 - 0.1, y1 - 0.1]] {
            fq("Wood", [[a[0], a[1], ZS], [a[2], a[1], ZS], [a[2], a[3], ZS], [a[0], a[3], ZS]]);
            fq("Lamp", [[a[0], a[3], c], [a[2], a[3], c], [a[2], a[1], c], [a[0], a[1], c]]);
        }
        self.bx(f, "Wood", x0 + 0.4, y0 + dp - 0.4, ZS, x1 - dp - 0.5, y0 + dp - 0.02, ZS + 1.0, "b");
        self.bx(f, "Cream", x0 + 0.35, y0 + dp - 0.46, ZS + 1.0, x1 - dp - 0.45, y0 + dp - 0.01, ZS + 1.08, "b");
        let z = 1.85;
        self.bx(f, "Wood", x0 + 0.5, y0 + dp - 0.28, z, x1 - dp - 0.2, y0 + dp, z + 0.06, "");
        self.bx(f, "Wood", x1 - dp, y0 + dp + 0.4, z, x1 - dp + 0.28, y1 - 0.5, z + 0.06, "");
        for i in 0..if self.m.near() { 6 } else { 0 } {
            let (t, mt) = ((i as f64 + 0.5) / 6.0, ["Accent", "Cream", "Leaf2"][i % 3]);
            let mix = |a: f64, b: f64| a + (b - a) * t;
            let (x, y) = (mix(x0 + 0.6, x1 - dp - 0.3), mix(y0 + dp + 0.5, y1 - 0.6));
            self.bx(f, mt, x - 0.1, y0 + dp - 0.22, z + 0.06, x + 0.1, y0 + dp - 0.06, z + 0.32, "b");
            self.bx(f, mt, x1 - dp + 0.06, y - 0.1, z + 0.06, x1 - dp + 0.22, y + 0.1, z + 0.32, "b");
        }
        for e in 0..2 {
            let (r, l, bs, south) = (h.wall(e), h.len(e), self.shopbays(hi, e), e == 0);
            let (r0, r1) = if south { (-0.02, l - SC) } else { (SC, l + 0.02) };
            let mut cur = r0;
            for b in bs.iter().map(|b| Some(*b)).chain([None]) {
                let u0 = b.map_or(r1, |b| b[0]);
                self.bx(r, "Frame", cur, -0.12, 0.0, u0, 0.22, ZH, "bt");
                self.bx(r, "Pave", cur - if cur != r0 { 0.04 } else { 0.0 }, -0.17, 0.0, u0 + if b.is_some() { 0.04 } else { 0.0 }, -0.12, 0.32, "bk");
                let Some([u0, u1]) = b else { break };
                self.bx(r, "Accent", u0, -0.06, 0.0, u1, 0.2, 0.55, "b");
                self.bx(r, "Edge", u0 - 0.05, -0.2, 0.55, u1 + 0.05, 0.24, 0.63, "");
                let w = u1 - u0;
                let k = count(w).max(2);
                for i in 1..k { let u = u0 + w * i as f64 / k as f64; self.bx(r, "Frame", u - 0.04, -0.06, 0.63, u + 0.04, 0.02, ZH, "bt") }
                self.bx(r, "Frame", u0, -0.07, 2.72, u1, 0.03, 2.82, "");
                self.m.quad_uv("Glass", r.p(u0, 0.0, 2.82), r.p(u1, 0.0, 2.82), r.p(u1, 0.0, ZH), r.p(u0, 0.0, ZH), [[u0, 0.0], [u1, 0.0], [u1, 0.4], [u0, 0.4]], [l, 4.0]);
                let um = (u0 + u1) / 2.0;
                self.bx(r, "Frame", um - 0.02, 0.7, 2.45, um + 0.02, 0.74, ZH - 0.05, "b");
                self.bx(r, "Accent", um - 0.2, 0.52, 2.2, um + 0.2, 0.92, 2.45, "");
                cur = u1;
            }
            self.bx(r, "Frame", if south { -0.02 } else { 0.0 }, -0.12, ZH, l + if south { 0.119 } else { 0.02 }, 0.2, 4.0, "");
            self.bx(r, "Edge", if south { -0.03 } else { 0.0 }, -0.3, 4.0, l + if south { 0.3 } else { 0.03 }, 0.0, h.zb + FL + 0.05, "k");
            let (s0, s1) = if south { (0.45, l - SC + 0.35) } else { (SC - 0.35, (l - 0.45).min(SC + 3.6)) };
            self.bx(r, "Accent", s0, -0.2, 3.4, s1, -0.12, 3.97, "k");
            if self.m.l == 2 { self.m.quad("Cream", r.p(s0 + 0.09, -0.24, 3.47), r.p(s1 - 0.09, -0.24, 3.47), r.p(s1 - 0.09, -0.24, 3.9), r.p(s0 + 0.09, -0.24, 3.9)) }
            else { self.bx(r, "Cream", s0 + 0.09, -0.24, 3.47, s1 - 0.09, -0.2, 3.9, "k") }
            let q = r.q((s0 + s1) / 2.0, -0.24);
            self.boards.push(Board { x: q[0], y: q[1], z: 3.685, face: r.a - PI / 2.0, w: s1 - s0 - 0.18, h: 0.43 });
            let (a0, a1) = if south { (0.55, l - SC + 0.05) } else { (SC - 0.05, l - 0.55) };
            let (n, o) = (count((a1 - a0) / 0.5).max(3), 1.32);
            if self.m.l == 2 { self.m.quad("Awn", r.p(a0, -o, 2.78), r.p(a1, -o, 2.78), r.p(a1, -0.13, 3.36), r.p(a0, -0.13, 3.36)); self.m.quad("Awn", r.p(a0, -o, 2.55), r.p(a1, -o, 2.55), r.p(a1, -o, 2.78), r.p(a0, -o, 2.78)) }
            for i in 0..if self.m.mid() { n } else { 0 } {
                let (u0, u1) = (a0 + (a1 - a0) * i as f64 / n as f64, a0 + (a1 - a0) * (i + 1) as f64 / n as f64);
                let mt = if i % 2 == 0 { "Accent" } else { "Cream" };
                let p = [r.p(u0, -o, 2.78), r.p(u1, -o, 2.78), r.p(u1, -0.13, 3.36), r.p(u0, -0.13, 3.36)];
                let dn = |p: V3, k: f64| [p[0], p[1], p[2] - k];
                self.m.quad(mt, p[0], p[1], p[2], p[3]);
                self.m.quad(mt, dn(p[0], 0.18), dn(p[1], 0.18), p[1], p[0]);
                if !self.m.near() { continue }
                self.m.quad(mt, dn(p[3], 0.03), dn(p[2], 0.03), dn(p[1], 0.03), dn(p[0], 0.03));
                self.m.quad(mt, dn(r.p(u1, -o + 0.03, 2.78), 0.18), dn(r.p(u0, -o + 0.03, 2.78), 0.18), r.p(u0, -o + 0.03, 2.75), r.p(u1, -o + 0.03, 2.75));
            }
            for u in [a0 + 0.02, a1 - 0.02] { self.bx(r, "Frame", u - 0.025, -o, 2.72, u + 0.025, -0.12, 2.77, "") }
            if south {
                let [u0, u1] = bs[0];
                self.bench(r, (u0 + u1) / 2.0, -0.52, (u1 - u0).min(1.7), false);
                if l > 4.5 { self.table(r, (u0 + u1) / 2.0 + 0.2, -1.5, 0.1) }
            } else {
                let k = ((l - SC - 0.6).div_euclid(2.5) as i64).max(1);
                for i in 0..k { self.table(r, SC + 0.3 + (l - SC - 0.6) * (i as f64 + 0.5) / k as f64, -1.2, 0.1) }
            }
            self.planter(r, if south { 0.55 } else { l - 0.55 }, -1.95, 0.9, 0.45, 0.1);
        }
        // the corner: a cut across it with the door, a floor to step on, and one solid post under the house
        self.doors.insert(0, f.q(x1 - SC / 2.0, y0 + SC / 2.0));
        self.m.poly("Cream", &[f.p(x1 - SC, y0, ZH - 0.03), f.p(x1, y0 + SC, ZH - 0.03), f.p(x1, y0, ZH - 0.03)]);
        self.prism(f, "Pave", &[[x1 - SC, y0], [x1, y0], [x1, y0 + SC]], 0.0, ZS + 0.03);
        let r = f.sub(x1 - SC, y0, PI / 4.0);
        let (l, m) = (SC * 2f64.sqrt(), SC * 2f64.sqrt() / 2.0);
        self.bx(r, "Frame", 0.0, 0.0, ZS, l, 0.12, ZH, "bt");
        self.bx(r, "Accent", m - 0.62, -0.06, ZS + 0.03, m + 0.62, 0.0, 2.6, "bk");
        self.bx(r, "Frame", m - 0.7, -0.09, 2.6, m + 0.7, 0.0, 2.7, "k");
        for (o, w, z0, z1, uv) in [(0.07, 0.42, 0.95, 2.4, [[0.2, 1.0], [1.0, 1.0], [1.0, 2.0], [0.2, 2.0]]), (0.02, 0.6, 2.78, 3.2, [[0.2, 1.0], [1.0, 1.0], [1.0, 1.4], [0.2, 1.4]])] {
            self.m.quad_uv("Glass", r.p(m - w, -o, z0), r.p(m + w, -o, z0), r.p(m + w, -o, z1), r.p(m - w, -o, z1), uv, [3.0, 9.0]);
        }
        self.bx(r, "Cream", m + 0.48, -0.16, 1.1, m + 0.53, -0.06, 1.6, "");
        if self.m.l == 2 { let c = f.sub(x1, y0, 0.0); self.m.quad("Frame", c.p(-0.4, 0.0, 0.0), c.p(0.0, 0.0, 0.0), c.p(0.0, 0.0, ZH), c.p(-0.4, 0.0, ZH)); self.m.quad("Frame", c.p(0.0, 0.0, 0.0), c.p(0.0, 0.4, 0.0), c.p(0.0, 0.4, ZH), c.p(0.0, 0.0, ZH)) }
        self.bx(f, "Frame", x1 - 0.38, y0, ZS, x1, y0 + 0.38, ZH, "b");
        self.bx(f, "Pave", x1 - 0.44, y0 - 0.06, 0.0, x1 + 0.06, y0 + 0.44, 0.5, "b");
        if h.lev < 2 { return }
        // the hanging sign over the corner
        let (r, l, zs) = (h.wall(0), h.len(0), h.zb + FL + 0.5);
        self.bx(r, "Frame", l - 0.33, -1.0, zs + 0.78, l - 0.27, 0.0, zs + 0.84, "");
        self.bx(r, "Accent", l - 0.34, -0.95, zs + 0.1, l - 0.26, -0.25, zs + 0.7, "");
        self.bx(r, "Cream", l - 0.36, -0.87, zs + 0.18, l - 0.24, -0.33, zs + 0.62, "");
    }
    /// Ties two houses of the village together: a low store under a lean-to roof, or a tall board gate. east: the path
    /// runs on that side.
    fn leanto(&mut self, hi: usize, gi: usize, east: bool, lean: bool) {
        let (h, g) = (self.hs[hi].clone(), self.hs[gi].clone());
        let xo = |k: &House, i: f64| if east { k.x1 - i } else { k.x0 + i };
        let far = |k: &House| ((k.x1 - k.x0) * 0.55).min(3.2);
        let mut a = [h.f.q(xo(&h, 0.7), h.y1 - 0.25), g.f.q(xo(&g, 0.7), g.y0 + 0.25), g.f.q(xo(&g, 0.7 + far(&g)), g.y0 + 0.25), h.f.q(xo(&h, 0.7 + far(&h)), h.y1 - 0.25)];
        let l = (a[1][0] - a[0][0]).hypot(a[1][1] - a[0][1]);
        if !(0.4..=3.4).contains(&l) { return }
        if !east { a = [a[1], a[0], a[3], a[2]] } // keep it counter-clockwise: the first side always faces the path
        let r = Fr::new(a[0][0], a[0][1], (a[1][1] - a[0][1]).atan2(a[1][0] - a[0][0]));
        let (m, wd, zc) = (l / 2.0, (l - 1.0).min(1.0), if lean && h.eave.min(g.eave) > 3.6 { 2.2 } else { 1.95 });
        if zc > 2.0 {
            let (zl, zt) = (2.75, 3.45);
            self.m.quad("Wood", at(a[0], 0.0), at(a[1], 0.0), at(a[1], zl), at(a[0], zl));
            self.m.quad("Wood", at(a[2], 0.0), at(a[3], 0.0), at(a[3], zt), at(a[2], zt));
            let n = norm([a[0][0] - a[3][0], a[0][1] - a[3][1], 0.0]);
            let o = |a: V2, k: f64, z: f64| [a[0] + n[0] * k, a[1] + n[1] * k, z];
            let p = [o(a[0], 0.3, zl - 0.04), o(a[1], 0.3, zl - 0.04), o(a[2], -0.25, zt + 0.05), o(a[3], -0.25, zt + 0.05)];
            let up = |p: V3| [p[0], p[1], p[2] + 0.14];
            self.m.quad("Roof", up(p[0]), up(p[1]), up(p[2]), up(p[3]));
            self.m.quad("Edge", p[3], p[2], p[1], p[0]);
            for (i, j) in [(0, 1), (2, 3)] { self.m.quad("Edge", p[i], p[j], up(p[j]), up(p[i])) }
        } else { self.bx(r, "Wood", 0.0, 0.0, 0.0, l, 0.12, 2.1, "b"); self.bx(r, "Edge", 0.0, -0.06, 2.1, l, 0.18, 2.2, "") }
        if wd > 0.55 {
            let (a, b) = (m - wd / 2.0, m + wd / 2.0);
            self.bx(r, "Accent", a, -0.06, 0.12, b, 0.0, zc, "k");
            self.bx(r, "Edge", a - 0.1, -0.09, 0.1, a, 0.0, zc + 0.1, "bk");
            self.bx(r, "Edge", b, -0.09, 0.1, b + 0.1, 0.0, zc + 0.1, "bk");
            self.bx(r, "Edge", a, -0.09, zc, b, 0.0, zc + 0.1, "k");
        }
    }

    // ------------------------------------------------------------ the streets: gardens, pavement or stoops
    /// shop = where the paved cafe corner begins on the south side and ends on the east; open = gaps for the garden court,
    /// skip = gaps on the east side
    fn street(&mut self, shop: Option<V2>, open: &[V2], skip: &[V2]) {
        let (w2, d2) = (self.w / 2.0, self.d / 2.0);
        let corner = self.gr == 3 && (self.pit([w2 - 1.25, -d2 + 1.25], 1.35, 6.2) || self.pit([w2 - 1.0, -d2 + 1.0], 1.0, 5.0));
        for side in 0..2 {
            let south = side == 0;
            let (mut a0, mut a1) = if south { (-w2, w2) } else { (-d2, d2) };
            if let Some(s) = shop { if south { a1 = s[0] } else { a0 = s[1] } }
            if corner && south { a1 -= 2.0 } // the tree on the corner stands free
            let gaps: Vec<V2> = self.gates[side].iter().map(|g| [g[0].min(g[1]), g[0].max(g[1])]).collect();
            let mut all: Vec<V2> = gaps.iter().map(|g| [g[0] - 0.15, g[1] + 0.15]).chain(if south { open } else { skip }.iter().copied()).collect();
            all.sort_by(|a, b| a.partial_cmp(b).unwrap());
            let (mut cur, end, mut segs) = (a0 + 0.05, a1 - 0.05, vec![]);
            for g in all { if g[0] > cur { segs.push((cur, g[0])) } cur = cur.max(g[1]) }
            if cur < end { segs.push((cur, end)) }
            let pt = |u: f64, o: f64| if south { [u, -d2 + o] } else { [w2 - o, u] };
            for (mut p, q) in segs {
                if self.gr == 3 { // pavement between the stoops: one seat, one bicycle stand or one long trough
                    if !south && p < -d2 + SET + 0.4 { p = -d2 + SET + 0.4 }
                    let l = q - p;
                    if l < 2.0 { continue }
                    let o = pt(p, 0.0);
                    let f = Fr::new(o[0], o[1], if south { 0.0 } else { PI / 2.0 });
                    let k = ((l / 5.5) as i64).max(1);
                    let s = l / k as f64;
                    for i in 0..k {
                        let (u, c) = ((i as f64 + 0.5) * s, self.cnt % 3);
                        self.cnt += 1;
                        if c == 1 && s > 2.6 {
                            self.bike(f, u, 0.75, "Accent"); self.bike(f, u + 0.3, 1.3, "Frame");
                            self.bx(f, "Frame", u - 0.75, 1.0, 0.1, u - 0.69, 1.06, 0.85, "b"); self.bx(f, "Frame", u + 0.98, 1.0, 0.1, u + 1.04, 1.06, 0.85, "b");
                            self.bx(f, "Frame", u - 0.75, 0.99, 0.85, u + 1.04, 1.07, 0.92, "");
                        } else if c == 0 { self.bench(f, u, 1.3, (s - 0.5).min(1.7), true) }
                        else { let q = f.q(u, 1.2); if !self.pit(q, 1.0, 5.0) { self.planter(f, u, 1.35, (s - 0.6).min(2.0), 0.6, 0.1) } }
                    }
                    continue;
                }
                self.pickets(pt(p, 0.0), pt(q, 0.0));
                for i in 0..((q - p) / 1.5) as i64 {
                    let c = pt(p + 0.75 + i as f64 * 1.5, 1.25 + 0.35 * self.r.random());
                    if self.solid(c, 0.0, None, 0.4) { continue }
                    if i % 3 == 1 { self.flowers(c) }
                    else if i % 3 == 2 && self.r.random() < 0.6 { self.tree(c, 0.8, 3.0, "Leaf2"); }
                    else { let r = 0.4 + 0.15 * self.r.random(); self.shrub(c, r, 0.12, None) }
                }
            }
            if self.gr != 3 { for g in gaps { if a0 - 0.1 <= g[0] && g[1] <= a1 + 0.1 { self.gate(pt(g[0], 0.0), pt(g[1], 0.0)) } } }
        }
    }
    fn ground(&mut self, lawns: &[[f64; 4]]) {
        let lawns = lawns.iter().filter(|r| r[2] - r[0] > 0.6 && r[3] - r[1] > 0.6);
        self.m.bx("Pave", -self.w / 2.0, -self.d / 2.0, 0.0, self.w / 2.0, self.d / 2.0, 0.1, "b");
        if !self.m.near() { let z = self.m.pick(0.0, 0.18, 0.2); for r in lawns.clone() { self.m.quad(/* a narrow bed is full of plants, a wide lawn is not */ if self.m.l == 2 && !self.small && (r[2] - r[0]).min(r[3] - r[1]) < 4.2 { "Lawn2" } else { "Lawn" }, [r[0], r[1], z], [r[2], r[1], z], [r[2], r[3], z], [r[0], r[3], z]) } return }
        for r in lawns { self.m.bx("Pave", r[0] - 0.14, r[1] - 0.14, 0.05, r[2] + 0.14, r[3] + 0.14, 0.13, "b"); self.m.bx("Lawn", r[0], r[1], 0.1, r[2], r[3], 0.16, "b") }
    }
    fn finish(&mut self, plan: &Plan) {
        const CAP: [&str; 10] = ["flue", "stack", "box", "flue", "flue", "stack", "box", "stack", "flue", "box"];
        let mut k = 0;
        for (m, (h, _)) in plan.iter().enumerate() {
            let (n, big, h) = (self.n, self.big, &mut self.hs[*h]);
            if (h.x1 - h.x0 > 3.0 && h.lev as f64 * FL + h.rise > 4.4) || (n == 1 && h.eave > 2.5) { h.cap = Some((CAP[m % 10], m / 2)) }
            if h.fit == "sun" { k += 1; if k % 2 == 0 || k > if big { 5 } else { 3 } { h.fit = ["two", "light", "long"][k % 3] } }
        }
        for (h, _) in plan { self.shell(*h); let h = &self.hs[*h]; self.area += (h.x1 - h.x0) * (h.y1 - h.y0) * (h.lev as f64 + if h.rise > 1.8 { 0.3 } else { 0.0 }) }
        for (h, ops) in plan { for o in ops { self.openings(*h, *o) } }
        self.pipes()
    }
    /// A low passage between two houses with a deck on it; where it is long enough, a stair from the deck to the garden,
    /// which lies east or west of it.
    fn link(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, east: bool) {
        let (zb, l, g) = (self.zb, y1 - y0, Fr::new(0.0, 0.0, 0.0));
        let zt = zb + FL - 0.35;
        let h = self.house(g, [x0, y0, x1, y1], 1, 'f', 0.0, "Wall2", Some(zt - zb));
        self.area += (x1 - x0) * l;
        self.m.prism("Wall2", &rect(x0, y0, x1, y1), 0.0, zt, None, None);
        self.m.bx("Edge", x0 - 0.16, y0, zt - 0.02, x1 + 0.16, y1, zt + 0.2, self.m.pick("", "fk", "bfk"));
        self.m.bx("Wood", x0 - 0.02, y0, zt + 0.2, x1 + 0.02, y1, zt + 0.27, self.m.pick("b", "bfk", "bfklr"));
        let zd = zt + 0.27;
        for e in 0..2 { if self.m.l == 2 && !self.low { break } let x = [x0 - 0.12, x1 + 0.12]; let r = Fr::new(x[e], if e == 1 { y0 } else { y1 }, if e == 1 { PI / 2.0 } else { -PI / 2.0 }); self.bx(r, "Brick", 0.0, 0.0, 0.0, l, 0.12, zb - 0.1, if self.m.l == 2 { "bk" } else { "bkt" }); self.bx(r, "Edge", 0.0, -0.02, zb - 0.1, l, 0.12, zb - 0.05, "bk") }
        let (yard, back, stair) = (if east { x1 + 0.04 } else { x0 - 0.04 }, if east { x0 - 0.04 } else { x1 + 0.04 }, l > 4.6);
        self.rail([back, y0], [back, y1], zd);
        let (r, r2) = (self.hs[h].wall(if east { 1 } else { 3 }), self.hs[h].wall(if east { 3 } else { 1 }));
        // u runs the other way on the west side: the glazed door always stands under the landing, at the north end
        let span = |a: f64, b: f64| if east { (a, b) } else { (l - b, l - a) };
        let (d0, d1) = if stair { span(l - 2.45, l - 0.45) } else { (0.35, l - 0.35) };
        self.window(r, &rc(d0, zb + 0.05, d1, zt - 0.55), 0.3, 0.14, "Accent", &[(d0 + d1) / 2.0], &[], 0.0);
        self.window(r2, &rc(0.6, zb + 0.75, l - 0.6, zt - 0.55), 0.36, 0.14, "Frame", &if l > 4.0 { vec![l / 3.0, 2.0 * l / 3.0] } else { vec![l / 2.0] }, &[], 0.0);
        self.planter(Fr::new(back + if east { 0.5 } else { -0.5 }, (y0 + y1) / 2.0, PI / 2.0), 0.0, 0.0, l * 0.5, 0.5, zd);
        if !stair { self.rail([yard, y0], [yard, y1], zd); return }
        self.table(Fr::new((x0 + x1) / 2.0 + if east { 0.55 } else { -0.55 }, y0 + 1.5, 0.6), 0.0, 0.0, zd);
        // the stair stands half a metre off the wall and runs south
        let (sw, k, ys) = (1.05, 14, y1 - 0.12);
        let (xl, dz) = (if east { x1 + 0.5 } else { x0 - 0.5 - sw }, (zd - 0.1) / k as f64);
        self.m.bx("Wood", if east { x1 + 0.02 } else { xl }, ys - 0.95, zd - 0.12, if east { xl + sw } else { x0 - 0.02 }, ys, zd, "");
        let (ya, yb) = (ys - 0.95, ys - 0.95 - 0.27 * (k as f64 - 0.5));
        self.steps.push([xl + sw / 2.0, yb - 0.6]);
        if self.m.near() { for i in 1..k { let i = i as f64; self.m.bx("Wood", xl + 0.04, ya - 0.27 * i, zd - dz * i - 0.09, xl + sw - 0.04, ya - 0.27 * (i - 1.0) + 0.03, zd - dz * i, "") } }
        else { self.m.quad("Wood", [xl, yb, 0.3], [xl + sw, yb, 0.3], [xl + sw, ya, zd], [xl, ya, zd]) }
        for x in if self.m.mid() { vec![xl, xl + sw - 0.06] } else { vec![] } {
            let u = x + 0.06;
            self.m.quad("Frame", [x, yb, 0.1], [x, yb, 0.42], [x, ya, zd + 0.02], [x, ya, zd - 0.42]);
            self.m.quad("Frame", [u, yb, 0.42], [u, yb, 0.1], [u, ya, zd - 0.42], [u, ya, zd + 0.02]);
            self.m.quad("Frame", [x, yb, 0.42], [u, yb, 0.42], [u, ya, zd + 0.02], [x, ya, zd + 0.02]);
            self.m.quad("Frame", [x, yb, 0.1], [u, yb, 0.1], [u, yb, 0.42], [x, yb, 0.42]);
        }
        for xo in [xl, xl + sw - 0.07] {
            for i in (0..k).step_by(3) { let (y, z) = (ya - 0.27 * i as f64, zd - dz * i as f64); self.m.bx("Frame", xo, y - 0.04, z - 0.1, xo + 0.07, y + 0.04, z + 0.95, "b") }
            let (a, b) = ([xo + 0.035, ya, zd + 0.95], [xo + 0.035, ya - 0.27 * 12.0, zd - dz * 12.0 + 0.95]);
            let d = norm(sub(a, b));
            self.m.obox("Frame", b, [1.0, 0.0, 0.0], cross(d, [1.0, 0.0, 0.0]), d, 0.1, 0.07, (a[1] - b[1]).hypot(a[2] - b[2]), "");
        }
        let xo = if east { xl + sw - 0.04 } else { xl + 0.04 };
        self.rail([yard, y0], [yard, ya], zd);
        self.rail([xo, ya], [xo, ys], zd);
        self.rail([yard, ys], [xo, ys], zd);
        let xp = if east { xo - 0.08 } else { xo - 0.04 };
        for y in [ys - 0.1, ys - 0.82] { self.m.bx("Frame", xp, y - 0.07, 0.1, xp + 0.12, y + 0.07, zd - 0.12, "b") }
    }
    /// A garden along the wall at x = wall: a paved strip of width p beside it, then lawn as far as `far`, with trees and
    /// flowers, cut every nine metres or so by a cross path with a bench and a table. Gives the middle of the paved strip.
    fn yard(&mut self, lawns: &mut Vec<[f64; 4]>, wall: f64, far: f64, p: f64, y0: f64, y1: f64) -> f64 {
        let s = (far - wall).signum();
        let (e, l) = (wall + s * p, (far - wall).abs() - p);
        if l >= 1.0 && y1 - y0 > 2.0 {
            let m = count((y1 - y0) / 9.0).max(1);
            for j in 0..m {
                let a = y0 + (y1 - y0) * j as f64 / m as f64 + if j == 0 { 0.0 } else { 0.9 };
                let b = y0 + (y1 - y0) * (j + 1) as f64 / m as f64 - if j == m - 1 { 0.0 } else { 0.9 };
                lawns.push([e.min(far), a, e.max(far), b]);
                let n = count((b - a) / 4.4).max(1);
                for i in 0..n {
                    let c = a + (b - a) * (i as f64 + 0.5) / n as f64;
                    if (i + j) % 2 == 0 && self.tree([e + s * l * 0.55, c], (l * 0.42).min(2.0).max(0.8), if l > 3.0 { 6.0 } else { 4.4 }, if j % 2 == 0 { "Leaf" } else { "Leaf2" }) { continue }
                    for t in 0..4 { let q = [e + s * l * (0.35 + 0.4 * self.r.random()), c + (t as f64 - 1.5) * 0.9]; let r = 0.42 + 0.2 * self.r.random(); self.shrub(q, r, 0.12, None) }
                }
                for t in [0.1, 0.5, 0.9] { self.flowers([e + s * 0.45, a + (b - a) * t]); self.shrub([far - s * 0.5, a + (b - a) * t], 0.45, 0.12, None) }
                if j < m - 1 && l > 1.8 { self.bench(Fr::new(e + s * l * 0.35, b + 0.75, 0.0), 0.0, 0.0, 1.5, true); if l > 4.2 { self.table(Fr::new(0.0, 0.0, 0.0), e + s * l * 0.78, b + 0.8, 0.1) } }
            }
        }
        wall + s * p / 2.0
    }

    // ============================================================ the three layouts
    /// shape 1: houses round a garden court open to the street
    fn court(&mut self) {
        const FITS: [&str; 4] = ["light", "sun", "long", "two"];
        let (w, d, n, gr) = (self.w, self.d, self.n, self.gr);
        let (w2, d2) = (w / 2.0, d / 2.0);
        let mut plan: Plan = vec![];
        let es = w >= 19.0; // a row of houses along the east street too
        let nc = count((w - 7.0) / (19.0 * self.wide)).max(1) as usize;
        let one = gr == 2 && !es; // a narrow lot with a cafe: the row stands on the corner, the garden behind it
        let mut rw = (w * 0.24).min(7.4).max(5.4);
        let bd = (d * 0.265).max(7.0).min(d - SET - 0.3 - 4.4).min(9.4);
        let (y_b, os, y_f, xl, xr) = (d2 - 0.3 - bd, 0.8, -d2 + SET, -w2 + 0.3, w2 - SET + 0.3);
        let nr = if es { nc + 1 } else { 1 };
        let cw = (xr - xl - nr as f64 * rw) / nc as f64;
        if one && xr - xl - rw < 3.4 { rw = xr - xl }
        let cols: Vec<f64> = if one { vec![xr - rw] } else { (0..nr).map(|i| xl + i as f64 * (rw + cw)).collect() };
        // house rows
        let (l, mut lk) = (y_b - y_f, 4.8);
        let mut k = count((l - lk) / (5.5 * self.wide)).max(2);
        let mut hl = (l - lk) / k as f64;
        if hl < 4.4 { lk = 2.9; k = count((l - lk) / (5.5 * self.wide)).max(2); hl = (l - lk) / k as f64 } // no room for the stair
        let nol = hl < 3.9;
        if nol { k = count(l / 5.5).max(1); hl = l / k as f64 }
        let mut shop = None;
        for (ci, &x) in cols.iter().enumerate() {
            let (first, last) = (ci == 0 && !one, ci == nr - 1 && (es || one));
            let at = if nol { 99 } else if !last { (k / 2).max(1) } else { (if k < 3 { k - 1 } else { k / 2 }).max(1) };
            let (mut pos, mut y) = (vec![], y_f);
            for i in 0..=k {
                if nol && i == k { break }
                if i == at { pos.push((y, y + lk, None)); y += lk } else { pos.push((y, y + hl, Some((i - (i > at) as i64) as usize))); y += hl }
            }
            for (ya, yb, i) in pos {
                let Some(i) = i else {
                    if last { self.link(x + 1.7, ya, x + rw - 0.9, yb, false) } else { self.link(x + 0.8, ya, x + rw - 1.7, yb, true) }
                    continue;
                };
                let (lev, ro, xa, xb);
                if last {
                    lev = if n > 2 { [n - 1, n - 1, n, n - 1, n, n - 1][i % 6] } else { [1, 2, 2, 1, 2, 2][i % 6] };
                    ro = ['n', 'w'][i % 2]; xa = x; xb = x + rw - [0.0, 0.85][i % 2];
                } else {
                    lev = if n > 2 && k > 2 { [n - 1, n, n, n, n][i.min(4)] } else { n };
                    ro = ['n', 'w', 'n', 'e', 'n'][i % 5];
                    let o = (i % 2) as f64;
                    (xa, xb) = if first { (x + os * o, x + rw - os * (1.0 - o)) } else { (x, x + rw - os * o) };
                }
                let lev = lev.max(1).min(n);
                let shp = last && i == 0 && gr == 2;
                let h = self.house(Fr::new(0.0, 0.0, 0.0), [xa, ya, xb, yb], lev, ro, [3.0, 2.7, 3.2, 2.6][(i + ci) % 4], ["Wall", "Wall2", "Wall"][(i + 2 * ci) % 3], if shp && lev == 1 { Some(3.75) } else { None });
                self.hs[h].fit = if ro != 'n' { FITS[(i + ci * 2) % 4] } else if i == 0 && last { "sun" } else { "two" };
                let mut ops = vec![];
                if last {
                    if shp { shop = Some(h); self.hs[h].shop = true }
                    ops.push(op(1, true, (i + 1) % 3, i % 2, 'E', true)); ops.push(op(3, i % 2 == 1, i % 3, 0, 'C', false));
                    if i == 0 { ops.push(op(0, true, 2, 1, 'S', false)) }
                } else {
                    ops.push(op(1, true, i % 3, i % 2, 'C', true)); ops.push(op(3, true, i % 2, 0, 'C', !first));
                    if i == 0 { ops.push(op(0, true, 0, 0, 'S', true)) }
                }
                ops.push(op(2, false, 0, 0, 'C', true));
                if i > 0 { ops.push(op(0, false, 1, 1, 'C', true)) }
                plan.push((h, ops));
            }
        }
        // the tall row at the back
        let mut cuts = vec![xl];
        let split = |cuts: &mut Vec<f64>, a: f64, b: f64| { cuts.push(a); let m = count((b - a) / 5.6).max(1); for j in 1..=m { cuts.push(a + (b - a) * j as f64 / m as f64) } };
        if es { for ci in 0..nc { split(&mut cuts, cols[ci] + rw, cols[ci + 1]) } cuts.push(cols[nr - 1] + rw) }
        else if one { let g = cols[0] - xl; let m = if g > 1.0 { count(g / 5.6).max(1) } else { 0 }; for j in 1..=m { cuts.push(xl + g * j as f64 / m as f64) } cuts.push(xr) }
        else { split(&mut cuts, cols[0] + rw, xr) }
        let nn = cuts.len() - 1;
        for i in 0..nn {
            let o = if 0 < i && i < nn - 1 { [0.0, 0.0, 0.9, 0.0][i % 4] } else { 0.0 };
            let bk = if nn > 1 { os * (i % 2) as f64 } else { 0.0 };
            let ro = if i < nn - 1 { ['e', 'n', 'w', 'n', 'e', 'n'][i % 6] } else { 'n' };
            let ri = if i == nn / 2 { 3.6 } else { [3.0, 2.6, 3.4, 2.4][i % 4] };
            let h = self.house(Fr::new(0.0, 0.0, 0.0), [cuts[i], y_b + o, cuts[i + 1], d2 - 0.3 - bk], n, ro, ri, ["Wall2", "Wall", "Wall2"][i % 3], None);
            self.hs[h].fit = match ro { 'n' => "long", 'e' => "light", _ => "sun" };
            plan.push((h, vec![op(0, true, (i + 1) % 3, i % 2, 'C', true), op(2, true, if i % 2 == 0 { [2, 1, 0][i % 3] } else { 1 }, i % 2, 'C', false), op(1, i == nn - 1, 1, 0, 'E', true), op(3, i == 0, 0, 1, 'C', false)]));
        }
        let (mut lawns, mut gaps) = (vec![], vec![]);
        self.finish(&plan);
        let (ya, yb) = (if gr == 3 { y_f } else { -d2 + 0.35 }, y_b - 2.6);
        if one {
            if cols[0] - xl > 1.0 { let c = self.yard(&mut lawns, cols[0], -w2 + 0.35, 2.4, ya, yb); gaps.push([c - 1.0, c + 0.8]); self.fence([-w2 + 0.12, y_b], [-w2 + 0.12, -d2 + 0.4], 1.3) }
        } else if !es { let c = self.yard(&mut lawns, cols[0] + rw, w2 - if gr == 3 { 2.2 } else { 0.35 }, 3.0, ya, yb); gaps.push([c - 0.7, c + 1.3]) }
        for ci in 0..if es { nc } else { 0 } {
            let (a, b) = (cols[ci] + rw, cols[ci + 1]);
            if b - a < 8.4 { let c = self.yard(&mut lawns, a, b - 0.9, 3.0, -d2 + 1.4, yb); gaps.push([c - 1.0, c + 1.3]); continue } // too narrow for a lawn on either side
            let (cx, pw) = ((a + b) / 2.0, 1.9);
            gaps.push([cx - 1.3, cx + 1.3]);
            let (y0, y1, hw) = (-d2 + 1.4, y_b - 2.6, (b - a) / 2.0 - 1.7);
            let m = count((y1 - y0) / 9.0).max(1);
            for j in 0..m {
                let p = y0 + (y1 - y0) * j as f64 / m as f64 + if j == 0 { 0.0 } else { 0.9 };
                let q = y0 + (y1 - y0) * (j + 1) as f64 / m as f64 - if j == m - 1 { 0.0 } else { 0.9 };
                lawns.push([cx - hw, p, cx - pw / 2.0, q]); lawns.push([cx + pw / 2.0, p, cx + hw, q]);
                for sx in [-1.0, 1.0] {
                    let c = cx + sx * (pw / 2.0 + hw) / 2.0;
                    if (j + (sx > 0.0) as i64) % 2 == 0 { self.tree([c, (p + q) / 2.0], (hw * 0.62).min(2.6), (hw * 1.9).clamp(if n > 2 { 6.0 } else { 5.0 }, 8.0), if sx < 0.0 { "Leaf" } else { "Leaf2" }); }
                    else { for t in 0..5 { let x = c + (self.r.random() - 0.5) * hw * 0.6; let r = 0.42 + 0.2 * self.r.random(); self.shrub([x, p + 0.8 + (q - p - 1.6) * t as f64 / 4.0], r, 0.12, None) } }
                    for t in [0.12, 0.5, 0.88] { self.flowers([cx + sx * (pw / 2.0 + 0.45), p + (q - p) * t]); self.shrub([cx + sx * (hw - 0.45), p + (q - p) * t], 0.4, 0.12, None) }
                }
                if j < m - 1 { self.bench(Fr::new(cx - hw * 0.62, q + 0.75, 0.0), 0.0, 0.0, 1.6, true); self.table(Fr::new(0.0, 0.0, 0.0), cx + hw * 0.62, q + 0.8, 0.1) }
            }
        }
        let e0 = -d2 + 0.3;
        if !one { lawns.push([-w2 + 0.35, e0, cols[0] + rw - 0.3, y_f + 1.0]) }
        for ci in 1..nr - (gr == 2 && es) as usize { lawns.push([cols[ci] + 0.3, e0, (cols[ci] + rw).min(if es && ci == nr - 1 { w2 - SET - 1.1 } else { w2 - 0.35 }), y_f + 1.0]) }
        if es || one { lawns.push([w2 - SET - 0.8, -d2 + 0.35, w2 - 0.35, d2 - 0.35]) }
        if gr == 3 { lawns.retain(|r| r[1] > e0 + 0.5) }
        let shop_h = shop.map(|h| self.hs[h].clone());
        if let Some(h) = &shop_h { lawns.retain(|r| r[2] <= w2 - SET + 0.5); lawns.push([w2 - SET - 0.8, h.y1 + 0.3, w2 - 0.35, d2 - 0.35]) }
        self.ground(&lawns);
        if let (Some(i), Some(h)) = (shop, &shop_h) { self.shopfront(i); self.street(Some([h.x0 - 0.2, h.y1 + 0.2]), &gaps, &[]) } else { self.street(None, &gaps, &[]) }
        if gr != 3 { for x in gaps.iter().flatten() { let t = if self.m.l == 2 { 0.28 } else { 0.2 }; self.m.bx("Brick", x - t, -d2 + 0.02, 0.08, x + t, -d2 + 0.02 + (t - 0.2) * 2.2 + 0.38, 1.7, "b"); self.m.bx("Edge", x - 0.27, -d2 - 0.03, 1.7, x + 0.27, -d2 + 0.47, 1.84, "") } }
    }
    /// shape 2: a terrace along the streets, its roofs rising and falling like a saw, gardens behind; on a wide lot a
    /// second row behind a mews
    fn row(&mut self) {
        let (w, d, nf, gr, o0) = (self.w, self.d, self.n, self.gr, Fr::new(0.0, 0.0, 0.0));
        let (w2, d2) = (w / 2.0, d / 2.0);
        let mut plan: Plan = vec![];
        let mews = w >= 40.0 && d >= 27.0;
        let rd = if d > 30.0 { 10.2 } else { 9.4 };
        let rd = if d - SET - 0.3 - rd > 4.4 { rd } else { (if d - SET < 10.6 { d - SET - 0.35 } else { d - SET - 2.6 }).min(10.6) };
        let re = (w * 0.38).max(6.8).min(9.8);
        let (y_f, xr) = (-d2 + SET, w2 - SET);
        let mut shop = None;
        let mut lawns: Vec<[f64; 4]> = vec![];
        let n = count((xr + w2 - 0.3) / 5.6).max(if w < 8.0 { 1 } else { 2 }) as usize;
        let hw = (xr + w2 - 0.3) / n as f64;
        for i in 0..n {
            let (x, c, k) = (-w2 + 0.3 + i as f64 * hw, i == n - 1, n - 1 - i);
            let o = if c { 0.0 } else { [0.0, 0.85][k % 2] };
            let lev = (if k % 3 != 1 || nf == 2 { nf } else { nf - 1 }).max(1);
            let ri = if nf == 2 { if k % 2 == 0 { 3.4 } else { 2.2 } } else if c { 3.4 } else { [2.6, 3.3, 2.9][i % 3] };
            let h = self.house(o0, [x, y_f + o, x + hw, y_f + rd - if c { 0.0 } else { 0.8 * (i % 2) as f64 }], lev, 'w', ri, ["Wall", "Wall2"][k % 2], if c && gr == 2 && lev == 1 { Some(3.75) } else { None });
            self.hs[h].fit = ["two", "sun", "light"][k % 3];
            if c && gr == 2 { shop = Some(h); self.hs[h].shop = true }
            let mut ops = vec![op(0, true, k % 3, 0, 'S', true), op(2, true, 2, 1, 'C', true), op(3, i == 0, 0, 1, 'C', false)];
            if c { ops.push(op(1, true, 0, 1, 'E', false)) }
            plan.push((h, ops));
        }
        let y0 = y_f + rd;
        let (mut ym, mut sk) = (0.0, vec![]);
        if !mews {
            let l = (d2 - 0.3 - y0).max(0.01);
            let m = if l > 4.2 { count(l / 5.6).max(1) } else { 0 } as usize;
            let l = l / m.max(1) as f64;
            let x0 = if m > 0 { xr - re } else { xr };
            for i in 0..m {
                let lev = (if i % 3 == 0 && nf > 2 { nf - 1 } else { nf }).max(1);
                let h = self.house(o0, [x0 + 0.8 * ((i + 1) % 2) as f64, y0 + i as f64 * l, xr - [0.85, 0.0][i % 2], y0 + (i + 1) as f64 * l], lev, 'n', [2.7, 3.5, 2.5][i % 3], ["Wall2", "Wall"][i % 2], None);
                self.hs[h].fit = ["sun", "two", "light"][i % 3];
                plan.push((h, vec![op(1, true, [1, 0, 2][i % 3], i % 2, 'E', true), op(3, true, (i + 1) % 3, 0, 'C', true), op(2, i == m - 1, 0, 0, 'C', false), op(0, false, 1, 1, 'C', true)]));
            }
            // low kitchens behind the south row
            for i in 0..n - 1 {
                let x = -w2 + 0.3 + i as f64 * hw;
                if x + hw < x0 - 0.5 && i % 2 == 0 && d2 - y0 > 4.0 { let h = self.house(o0, [x, y0 - 0.4, x + hw * 0.5, y0 + 2.4], 1, 's', 1.0, "Wall2", Some(2.1)); plan.push((h, vec![op(2, false, 0, 0, 'C', true), op(1, false, 0, 0, 'C', true)])) }
            }
            self.finish(&plan);
            let left = d2 - 0.3 - y0;
            let split = left > 11.0;
            let gl = if split { (left * 0.42).min(9.0) } else { left };
            let (xe, xw) = (if m > 0 { x0 - 0.3 } else { w2 - 0.12 }, -w2);
            if left > 1.5 {
                if split { lawns.push([xw + 0.35, y0 + gl + 0.5, x0 - 0.9, d2 - 0.35]) }
                for i in 0..n {
                    let (a, b) = (xw + 0.3 + i as f64 * hw, (if m > 0 { x0 - 0.6 } else { xr }).min(xw + 0.3 + (i + 1) as f64 * hw));
                    if b - a < 1.6 { continue }
                    let g0 = y0 + if left > 4.0 { 2.8 } else { 0.3 };
                    if y0 + gl - 0.4 > g0 + 0.6 { lawns.push([a + 0.3, g0, b - 0.3, y0 + gl - 0.4]) }
                    if a > xw + 1.0 { self.fence([a, y0 + 0.1], [a, y0 + gl], 1.6) }
                    self.tree([a + (b - a) * 0.6, y0 + gl * 0.72], (left * 0.3).min(1.3), if left > 4.0 { 4.6 } else { 3.2 }, ["Leaf", "Leaf2"][i % 2]);
                    for q in 0..3 { let q = q as f64; if left > 7.0 { self.shrub([a + 0.8, y0 + 3.2 + q * 1.1], 0.4, 0.12, None) } self.shrub([a + 0.8 + (b - a - 1.6) * q / 2.0, y0 + gl - 0.9], 0.45, 0.12, None) }
                }
                if split { self.fence([xw + 0.1, y0 + gl], [xe, y0 + gl], 1.6) }
                self.fence([xw + 0.1, d2 - 0.12], [xe + if m > 0 { 0.3 } else { 0.0 }, d2 - 0.12], 1.6);
                self.fence([xw + 0.12, d2 - 0.2], [xw + 0.12, y0], 1.6);
                if m == 0 { self.fence([w2 - 0.12, y0], [w2 - 0.12, d2 - 0.2], 1.6) }
            }
            let yy = y0 + gl;
            for i in 0..if split { m } else { 0 } {
                let b = y0 + (i + 1) as f64 * l;
                if b > yy + 2.0 && b < d2 - 1.5 { self.fence([xw + 0.3, b], [x0, b], 1.6) }
                let c = y0 + (i as f64 + 0.5) * l;
                if c <= yy { continue }
                let wy = x0 - 0.9 - xw;
                self.tree([xw + 0.35 + wy * (0.3 + 0.2 * (i % 2) as f64), c], (wy * 0.32).min(1.8), 6.0, ["Leaf2", "Leaf"][i % 2]);
                if wy > 6.0 { self.tree([x0 - 3.6, c + 0.8], 1.1, 3.8, "Leaf"); }
                for q in 0..4 { let q = q as f64; self.shrub([xw + 0.8 + q * (wy - 1.0) / 3.0, b - 0.8], 0.45, 0.12, None); self.flowers([xw + 1.0 + q * (wy - 1.4) / 3.0, c - 1.6]) }
                if wy > 4.0 { self.bench(o0, (x0 + xw) / 2.0, b - 1.5, 1.6, true) }
            }
        } else {
            let (y2, hw2) = (d2 - 0.3 - 8.4, (w - 0.6) / n as f64);
            for i in 0..n {
                let x = -w2 + 0.3 + i as f64 * hw2;
                let lev = if i % 3 != 0 { nf } else { (nf - 1).max(1) };
                let h = self.house(o0, [x, y2 + [0.8, 0.0][i % 2], x + hw2 - if i == n - 1 { 1.6 } else { 0.0 }, d2 - 0.3 - [0.0, 0.8][i % 2]], lev, if i % 4 == 3 { 'n' } else { 'e' }, [3.2, 2.6, 3.0][i % 3], ["Wall2", "Wall"][i % 2], None);
                self.hs[h].fit = ["light", "sun", "two", "long"][i % 4];
                plan.push((h, vec![op(0, true, (i + 1) % 3, i % 2, 'C', true), op(2, true, if i % 2 == 0 { [0, 2, 1, 0][i % 4] } else { 1 }, 0, 'C', false), op(1, i == n - 1, 0, 0, 'C', false), op(3, false, 1, 0, 'C', true)]));
            }
            for i in (0..n - 1).step_by(2) { let x = -w2 + 0.3 + i as f64 * hw; let h = self.house(o0, [x, y0 - 0.4, x + hw * 0.5, y0 + 2.2], 1, 's', 1.0, "Wall2", Some(2.1)); plan.push((h, vec![op(2, false, 0, 0, 'C', true)])) }
            self.finish(&plan);
            ym = (y0 + y2) / 2.0;
            let pw = 0.95;
            for i in 0..n {
                let (a, b) = (-w2 + 0.3 + i as f64 * hw, (-w2 + 0.3 + (i + 1) as f64 * hw).min(w2 - SET - 0.1));
                lawns.push([a + 0.35, y0 + 0.3, b - 0.35, ym - pw - 0.35]);
                if i > 0 { self.fence([a, y0], [a, ym - pw - 0.2], 1.4) }
                self.tree([b - 1.6, ym - pw - 1.7], 1.35, 4.8, ["Leaf", "Leaf2"][i % 2]);
                for t in 0..3 { self.shrub([a + 0.8 + (b - a - 1.6) * t as f64 / 2.0, ym - pw - 0.75], 0.4, 0.12, None) }
            }
            for i in 0..n {
                let (a, b) = (-w2 + 0.3 + i as f64 * hw2, -w2 + 0.3 + (i + 1) as f64 * hw2);
                lawns.push([a + 0.35, ym + pw + 0.35, b - 0.35 - if i == n - 1 { 1.4 } else { 0.0 }, y2 - 1.6]);
                for t in 0..3 { self.shrub([a + 0.8 + (b - a - 1.6) * t as f64 / 2.0, ym + pw + 0.8], 0.42, 0.12, None) }
                self.tree([a + if i % 2 == 1 { 1.4 } else { hw2 - 1.5 }, ym + pw + 1.6], 1.0, 3.6, ["Leaf2", "Leaf"][i % 2]);
            }
            for i in (0..n).step_by(3) { self.bench(Fr::new(-w2 + 4.0 + i as f64 * hw2, ym + pw + 0.1, 0.0), 0.0, 0.0, 1.6, true) }
        }
        let xx = xr - 1.0;
        let shop_h = shop.map(|h| self.hs[h].clone());
        let ys = shop_h.as_ref().map_or(-d2 + 0.35, |h| h.y1 + 0.3);
        if gr != 3 {
            lawns.push([-w2 + 0.35, -d2 + 0.35, shop_h.as_ref().map_or(xx, |h| h.x0) - 0.3, y_f + 1.0]);
            if mews { lawns.push([xx, ys, w2 - 0.35, ym - 1.3]); lawns.push([w2 - 1.6, ym + 1.3, w2 - 0.35, d2 - 0.35]) } else { lawns.push([xx, ys, w2 - 0.35, d2 - 0.35]) }
        }
        self.ground(&lawns);
        if mews { sk.push([ym - 1.1, ym + 1.1]) }
        if let (Some(i), Some(h)) = (shop, &shop_h) { self.shopfront(i); self.street(Some([h.x0 - 0.2, h.y1 + 0.2]), &[], &sk) } else { self.street(None, &[], &sk) }
        if mews {
            for y in sk[0] { self.m.bx("Brick", w2 - 0.42, y - 0.2, 0.08, w2 - 0.02, y + 0.2, 2.6, "b") }
            self.m.bx("Edge", w2 - 0.5, ym - 1.45, 2.6, w2, ym + 1.45, 2.78, "");
            self.m.bx("Accent", w2 - 0.3, ym - 1.0, 2.15, w2 - 0.12, ym + 1.0, 2.55, "");
        }
    }
    /// shape 3: separate small houses at slightly different angles along a winding path
    fn village(&mut self) {
        let (w, d, n, gr) = (self.w, self.d, self.n, self.gr);
        let (w2, d2) = (w / 2.0, d / 2.0);
        let mut plan: Plan = vec![];
        let ng = count(w / (22.0 * self.wide)).max(1) as usize;
        let gw = w / ng as f64;
        let pw = if gw > 17.0 { 3.2 } else { 2.2 };
        let nr = count((d - SET) / (8.7 * self.wide)).max(2) as usize;
        let y_f = -d2 + SET;
        let rp = (d2 - 0.45 - y_f) / nr as f64;
        let amp = if gw > 17.0 { 0.75 } else { 0.3 };
        const ANG: [f64; 8] = [5.0, -7.0, -4.0, 6.0, -6.0, 4.0, 7.0, -5.0];
        let path = |y: f64, cx: f64| cx + amp * ((y - y_f) / rp * PI * 0.8 + 0.6).sin();
        let (mut cols, mut mids, mut green, mut shop, mut commons) = (vec![], vec![], None, None, Vec::<[f64; 4]>::new());
        for g in 0..ng {
            let (last, gx) = (g == ng - 1, -w2 + g as f64 * gw);
            let (gx0, gx1) = (gx + 0.45, gx + gw - if last { SET } else { 0.45 });
            let cx = (gx0 + gx1) / 2.0;
            mids.push(cx);
            for c in 0..2 {
                let west = c == 0;
                let east = !west && last && nr > 2; // a green of its own opens to the east street
                let mr = if east { nr - 1 } else { nr };
                let gn = if east { (d2 - 0.45 - y_f - 7.5 * self.wide * mr as f64).clamp(5.2, 9.0) } else { 0.0 };
                let rq = (d2 - 0.45 - y_f - gn) / mr as f64;
                let at = mr / 2;
                let mut col = vec![];
                for r in 0..mr {
                    let i = r * 2 + c + g * 3;
                    if !west && !last && nr > 2 && r == 1 + g % (nr - 2) { commons.push([cx + pw / 2.0 + 0.3, y_f + r as f64 * rq - 0.4, gx1, y_f + (r + 1) as f64 * rq]); continue } // left open
                    let up = if r >= at { gn } else { 0.0 };
                    let (ya, yb) = (y_f + r as f64 * rq + if r > 0 { 0.35 } else { 0.0 } + up, y_f + (r + 1) as f64 * rq - 0.75 + up);
                    let yc = (ya + yb) / 2.0;
                    let px = path(yc, cx);
                    let (xa, xb) = if west { (gx0 + if r % 2 == 1 && g == 0 { 0.6 } else { 0.0 }, px - pw / 2.0) } else { (px + pw / 2.0, gx1) };
                    if east { green = Some([y_f + at as f64 * rq - 0.75, y_f + at as f64 * rq + gn]) }
                    let corner = r == 0 && !west && last;
                    let an = if corner { -3f64 } else { ANG[(i + r) % 8] * if gw > 17.0 { 1.0 } else { 0.6 } }.to_radians();
                    let (aw, ad, s, co) = (xb - xa, yb - ya, an.sin().abs(), an.cos());
                    let hw = aw - ad * s;
                    let mut hd = ad - aw * s;
                    if i % 3 == 1 && !corner { hd = hd.min(hw * 0.82) }
                    let _ = co;
                    let f = Fr::new((xa + xb) / 2.0, yc, an);
                    let mut lev = if n > 2 { [n - 1, n, n, n - 1, n][(i + c) % 5] } else { [2, 1, 2, 2, 1][(i + c) % 5] }.max(1).min(n);
                    if corner { lev = (n - 1).max(2).min(n) }
                    if r == mr - 1 { lev = n }
                    let ro = if corner { 'p' } else { ['v', 'p', 'q', 'u'][(r * 3 + c + g) % 4] };
                    let shp = corner && gr == 2;
                    self.gab = true;
                    let h = self.house(f, [-hw / 2.0, -hd / 2.0, hw / 2.0, hd / 2.0], lev, ro, 0.0, ["Wall", "Wall2", "Wall"][i % 3], Some(if shp && lev == 1 { 3.75 } else if lev == n && n > 1 { 2.35 } else { 2.75 }));
                    self.hs[h].fit = ["two", "sun", "light", "sun"][i % 4];
                    if shp { shop = Some(h); self.hs[h].shop = true }
                    col.push(h);
                    let mut ops = vec![];
                    let pf = if west { 1 } else { 3 };
                    let (mut main, mut sd) = (pf, 'C');
                    if !west && last && r > 0 { main = 1; sd = 'E' }
                    if r == 0 { main = 0; sd = 'S' }
                    for e in 0..4 {
                        ops.push(if e == main { op(e, true, [0, 2, 1][i % 3], i % 2, sd, true) }
                            else if e == pf { op(e, true, [2, 0][i % 2], i % 2, 'C', r % 2 == 1) }
                            else if (e == 3 && west) || (e == 1 && !west) || (e == 2 && r == mr - 1) || (e == 0 && r == 0) { op(e, true, [1, 0, 2][(i + r) % 3], i % 2, 'C', false) }
                            else { op(e, false, i % 2, 0, 'C', true) });
                    }
                    plan.push((h, ops));
                }
                cols.push((c, col));
            }
        }
        self.finish(&plan);
        for (c, l) in &cols { for r in 1..l.len() { self.leanto(l[r - 1], l[r], *c == 0, (r - 1 + c) % 2 == 0) } }
        let shop_h = shop.map(|h| self.hs[h].clone());
        let mut lawns = vec![[-w2 + 0.35, -d2 + 0.35, shop_h.as_ref().map_or(w2 - 0.35, |h| h.f.x + h.x0 - 0.5), d2 - 0.35]];
        if let Some(h) = &shop_h { lawns.push([lawns[0][2] + 0.01, h.f.y + h.y1 + 0.9, w2 - 0.35, d2 - 0.35]) }
        if gr == 3 { lawns[0][1] = y_f + 1.0; lawns[0][2] = w2 - SET - 0.8 } // the paving of the steps lies beside the lawn, not over it
        self.ground(&lawns);
        if gr == 3 { let z = self.m.pick(0.18, 0.26, 0.3); self.m.bx("Pave", -w2 + 0.2, -d2 + 0.2, 0.1, w2 - 0.2, y_f + 1.2, z, "b"); self.m.bx("Pave", w2 - SET - 1.0, y_f + 1.2, 0.1, w2 - 0.2, d2 - 0.2, z, "b") }
        let mut sk: Vec<V2> = vec![];
        if let Some(gn) = green {
            let ym = (gn[0] + gn[1]) / 2.0;
            let x0 = path(ym, mids[ng - 1]) + 0.42;
            sk.push([ym - 1.1, ym + 1.1]);
            let k = self.m.pick(8usize, 6, 3);
            let x9 = if gr == 3 { (w2 - SET - 0.9).max(x0 + 1.2) } else { w2 - 0.05 }; // it ends at the paving of the steps
            let f: Vec<V2> = (0..=k).map(|t| { let t = t as f64 / k as f64; [x0 + 0.6 + (x9 - x0 - 0.6) * t, ym + 0.55 * (t * PI * 2.0).sin()] }).collect();
            for s in f.windows(2) {
                let ([ax, ay], [bx, by]) = (s[0], s[1]);
                self.m.quad("Pave", [ax, ay - 0.75, 0.25], [bx, by - 0.75, 0.25], [bx, by + 0.75, 0.25], [ax, ay + 0.75, 0.25]);
                if !self.m.near() { continue }
                self.m.quad("Brick", [ax, ay - 0.75, 0.1], [bx, by - 0.75, 0.1], [bx, by - 0.75, 0.25], [ax, ay - 0.75, 0.25]);
                self.m.quad("Brick", [bx, by + 0.75, 0.1], [ax, ay + 0.75, 0.1], [ax, ay + 0.75, 0.25], [bx, by + 0.75, 0.25]);
            }
            let [ex, ey] = f[k];
            if self.m.near() { self.m.quad("Brick", [ex, ey - 0.75, 0.1], [ex, ey + 0.75, 0.1], [ex, ey + 0.75, 0.25], [ex, ey - 0.75, 0.25]) }
            let gd = gn[1] - gn[0];
            let big = (gd * 0.3).min(2.7);
            if !self.tree([w2 - 4.0, ym + gd * 0.24], big, 3.4 * big, "Leaf2") { self.tree([w2 - 3.4, ym + 1.95], 1.7, 6.4, "Leaf2"); }
            self.tree([w2 - 7.2, ym - 1.9], 1.2, 4.6, "Leaf");
            self.bench(Fr::new(w2 - 5.6, ym + 1.6, 0.0), 0.0, 0.0, 1.8, true);
            for t in if gr != 3 { 1 } else { 2 }..5 {
                let x = w2 - 1.2 - t as f64 * 1.7;
                if t % 2 == 1 { self.flowers([x, ym - 1.75]); self.shrub([x - 0.8, ym + 2.6], 0.45, 0.12, None) } else { self.shrub([x, ym - 1.75], 0.45, 0.12, None); self.flowers([x - 0.8, ym + 2.6]) }
            }
            if gr != 3 { for y in sk[0] { self.m.bx("Brick", w2 - 0.4, y - 0.2, 0.08, w2 - 0.02, y + 0.2, 1.5, "b"); self.m.bx("Edge", w2 - 0.47, y - 0.27, 1.5, w2 + 0.03, y + 0.27, 1.64, "") } }
        }
        for (i, c) in commons.iter().enumerate() { // a green between the houses: one great tree, a table, flowers round it
            let (x, y, s) = ((c[0] + c[2]) / 2.0, (c[1] + c[3]) / 2.0, (c[2] - c[0]).min(c[3] - c[1]));
            let big = (s * 0.32).min(2.9);
            self.tree([x + 0.8, y + 0.6], big, 3.2 * big, if i % 2 == 0 { "Leaf" } else { "Leaf2" });
            self.table(Fr::new(0.0, 0.0, 0.0), x - s * 0.28, y - s * 0.3, 0.12); self.bench(Fr::new(x + s * 0.2, y - s * 0.34, 0.0), 0.0, 0.0, 1.6, true);
            for t in 0..5 { let q = [c[0] + (c[2] - c[0]) * (0.1 + 0.2 * t as f64), c[3] - 0.7]; if !self.solid(q, 0.0, None, 0.4) { if t % 2 == 0 { self.shrub(q, 0.55, 0.12, None) } else { self.flowers(q) } } }
        }
        for (g, &cx) in mids.iter().enumerate() {
            let k = self.m.pick(14, 10, 5);
            let ys = -d2 + if gr != 3 { 0.1 } else { SET + 1.0 };
            let l: Vec<V2> = (0..=k).map(|t| { let y = ys + (d2 - 0.3 - ys) * t as f64 / k as f64; [path(y, cx), y] }).collect();
            let hw = 0.85;
            for (mt, o0, o1, z) in [("Pave", -hw, hw, 0.22), ("Brick", hw, hw + 0.16, 0.3), ("Brick", -hw - 0.16, -hw, 0.3)].into_iter().take(if self.m.near() || (self.small && self.m.mid()) { 3 } else { 1 }) {
                for s in l.windows(2) {
                    let ([ax, ay], [bx, by]) = (s[0], s[1]);
                    self.m.quad(mt, [ax + o0, ay, z], [ax + o1, ay, z], [bx + o1, by, z], [bx + o0, by, z]);
                    if !self.m.near() { continue }
                    self.m.quad(mt, [ax + o1, ay, 0.1], [bx + o1, by, 0.1], [bx + o1, by, z], [ax + o1, ay, z]);
                    self.m.quad(mt, [bx + o0, by, 0.1], [ax + o0, ay, 0.1], [ax + o0, ay, z], [bx + o0, by, z]);
                }
                let [x, y] = l[0];
                self.m.quad(mt, [x + o0, y, 0.1], [x + o1, y, 0.1], [x + o1, y, z], [x + o0, y, z]);
            }
            for r in 0..=nr {
                let y = y_f + r as f64 * rp - 0.3;
                for sx in [-1.0, 1.0] { for t in 0..3 {
                    let p = [path(y, cx) + sx * (1.6 + t as f64 * 1.5), y];
                    if shop_h.as_ref().is_some_and(|h| p[0] > h.f.x + h.x0 - 0.8 && p[1] < h.f.y + h.y1 + 1.2) { continue }
                    if !self.solid(p, 0.0, None, 0.3) && self.inlot(p, 0.5) && (gr != 3 || (y > y_f + 1.7 && p[0] < w2 - SET - 1.5)) { if t == 1 { self.flowers(p) } else { self.shrub(p, 0.45, 0.12, None) } }
                } }
                if r > 0 && r < nr {
                    let x = path(y, cx) + if r % 2 == 1 { 3.2 } else { -3.2 };
                    if !self.tree([x, y], 1.0, 5.2, if r % 2 == 1 { "Leaf" } else { "Leaf2" }) { self.tree([x, y], 0.75, 4.4, "Leaf"); }
                }
            }
            if g < ng - 1 { for r in 0..nr { self.shrub([-w2 + (g + 1) as f64 * gw, y_f + (r as f64 + 0.5) * rp], 0.5, 0.12, None) } }
        }
        let gaps: Vec<V2> = mids.iter().map(|cx| { let x = path(-d2, *cx); [x - 1.1, x + 1.1] }).collect();
        if let (Some(i), Some(h)) = (shop, &shop_h) { self.shopfront(i); self.street(Some([h.f.x + h.x0 - 0.3, h.f.y + h.y1 + 0.3]), &gaps, &sk) } else { self.street(None, &gaps, &sk) }
        if gr != 3 { for x in gaps.iter().flatten() { let t = if self.m.l == 2 { 0.28 } else { 0.2 }; self.m.bx("Brick", x - t, -d2 + 0.02, 0.08, x + t, -d2 + 0.02 + (t - 0.2) * 2.2 + 0.38, 1.5, "b"); self.m.bx("Edge", x - 0.27, -d2 - 0.03, 1.5, x + 0.27, -d2 + 0.47, 1.64, "") } }
        self.fence([-w2 + 0.12, d2 - 0.2], [-w2 + 0.12, y_f], 1.3); self.fence([w2 - 0.4, d2 - 0.12], [-w2 + 0.2, d2 - 0.12], 1.3)
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    for s in ["Leaf", "Leaf2"] { m.soft.push(s.into()) }
    let mut b = B {
        m, r: Rand::new(7), w: lot.w, d: lot.d, n: lot.floors.max(1) as i64, gr: lot.ground, zb: if lot.ground == 3 { 1.0 } else { 0.55 }, big: lot.w * lot.d > 1300.0,
        hs: vec![], cnt: 0, gates: Default::default(), steps: vec![], bare: false, vast: lot.w * lot.d > 2200.0, small: lot.w * lot.d < 640.0, gab: false, low: lot.floors == 1, wide: 1.0 + ((lot.w * lot.d - 1300.0) / 1700.0).clamp(0.0, 1.0) * 0.3, area: 0.0, doors: vec![], boards: vec![],
    };
    match lot.shape { 1 => b.court(), 2 => b.row(), _ => b.village() }
    Info { area: b.area, trays: vec![], pave: 0.1, doors: b.doors, boards: b.boards, eaves: 0.0 }
}
