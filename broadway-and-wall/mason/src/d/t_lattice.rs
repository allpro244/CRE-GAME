//! White lattice tower: a glass body that swells and pinches, a white folding frame of leaning columns in front of it, a
//! planted ledge at every fold, an open crown round a roof garden. Under 40 m of front it is one tower with a lower
//! shoulder before it; from 40 m two towers stand on a planted podium.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Info, Lot};
use std::f64::consts::PI;

/// `MASON_GOLD=1 cargo build` draws the Blender script face for face at the near level, for golden.py to compare. The
/// game's build leaves out what nobody can see, closes a few gaps, and has rules for sizes the script was not made for.
const GOLD: bool = option_env!("MASON_GOLD").is_some();
const FL: f64 = 3.55;
const UP: V3 = [0.0, 0.0, 1.0];
/// The cut corners' sides of a ring, as a set of side numbers (bit i = side i).
const CUTS: u8 = 0b1010_1010;
/// The four long sides of a ring: side number and which way it looks.
const SIDE: [(usize, V2); 4] = [(0, [0.0, -1.0]), (2, [1.0, 0.0]), (4, [0.0, 1.0]), (6, [-1.0, 0.0])];
/// Always 8 points, south wall first (0 S, 1 SE, 2 E, 3 NE, 4 N, 5 NW, 6 W, 7 SW).
type Ring = [V2; 8];
type Box4 = [f64; 4]; // x0, y0, x1, y1

// ---------------------------------------------------------------- plan rings
fn oct(r: Box4, s: f64, cx: f64, cy: f64) -> Ring {
    let (x0, y0, x1, y1) = (r[0] + s, r[1] + s, r[2] - s, r[3] - s);
    [[x0 + cx, y0], [x1 - cx, y0], [x1, y0 + cy], [x1, y1 - cy], [x1 - cx, y1], [x0 + cx, y1], [x0, y1 - cy], [x0, y0 + cy]]
}
/// A ring pushed inwards by g; the cut corners shrink with it but never turn inside out.
fn off(p: &Ring, g: f64) -> Ring {
    let (x0, y0, x1, y1) = (p[7][0], p[0][1], p[2][0], p[4][1]);
    let k = |c: f64| c.min(0.12).max(c - 0.586 * g);
    oct([x0, y0, x1, y1], g, k(p[0][0] - x0), k(p[7][1] - y0))
}
fn area(p: &Ring) -> f64 { (0..8).map(|i| { let j = (i + 1) % 8; p[i][0] * p[j][1] - p[j][0] * p[i][1] }).sum::<f64>() * 0.5 }
/// The plain rectangle round a ring, still 8 points.
fn sq(p: &Ring) -> Ring {
    let (x0, y0, x1, y1) = (p[7][0], p[0][1], p[2][0], p[4][1]);
    [[x0, y0], [x1, y0], [x1, y0], [x1, y1], [x1, y1], [x0, y1], [x0, y1], [x0, y0]]
}
fn far2(a: V2, b: V2) -> f64 { (b[0] - a[0]).hypot(b[1] - a[1]) }
fn skips(s: u8, i: usize) -> bool { s >> i & 1 == 1 }
fn v3(o: V2) -> V3 { [o[0], o[1], 0.0] }
/// Python's int(max(1, round(x))), and never without end
fn many(x: f64, least: f64) -> usize { round_even(x).max(least) as usize }
/// How far a casting that folds with the frame (su, sd) stands out along its middle, so that it still clears the beam behind
/// it, 0.10 out, at that beam's edges: hb = half the beam's height, t = its share of the casting, tip = how far its ends do.
fn ridge(su: f64, sd: f64, t: f64, hb: f64, tip: f64) -> f64 { tip + (0.13 - tip + (-su).max(-sd).max(0.0) * hb) / (1.0 - t) }

/// One of the building's volumes. `r` = plan box; `z` = fold heights, starting at the foot (a pinch), then swell, pinch,
/// swell ... the last one is the roof (a swell).
struct Tower {
    r: Box4, z: Vec<f64>, amp: f64, taper: f64,
    /// sides that stand against the other volume, up to the height `hidez`
    hide: u8, hidez: f64,
    nx: usize, ny: usize, bx: f64, by: f64,
    /// sides (0 S, 1 E, 2 N, 3 W) with an entrance, as a set
    gates: u8,
    lob: Ring, hc: f64, roof: f64, court: Box4, stair: bool,
}
struct B<'a> { m: &'a mut Mesh, r: Rand, n: f64, h: f64, x: f64, y: f64, d: f64, slim: bool, big: bool, lean: u8, cw: f64, cd: f64, vol: f64 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, n) = (lot.w, lot.d, lot.floors as f64);
    let big = w >= 40.0 && d > 45.0;
    // the frame grows with the building
    let (cw, cd) = if big { (1.12, 0.9) } else { (0.78, 0.66) };
    for s in ["Leaf", "Leaf2"] { m.soft.push(s.into()) }
    let mut b = B { m, r: Rand::new(11), n, h: n * FL, x: w / 2.0, y: d / 2.0, d, slim: w < 40.0, big, lean: 0, cw, cd, vol: 0.0 };
    if b.slim { b.shoulder() } else { b.twins() }
    Info { area: b.vol / FL, ..Default::default() }
}

impl B<'_> {
    // ------------------------------------------------------------ flat pieces
    /// Level strip between an outer ring and an inner ring.
    fn flat(&mut self, mat: &str, a: &Ring, b: &Ring, z: f64, skip: u8, up: bool) {
        for i in 0..8 {
            if skips(skip, i) { continue }
            let j = (i + 1) % 8;
            let mut q: Vec<V2> = Vec::with_capacity(4);
            for p in [a[i], a[j], b[j], b[i]] { if !q.iter().any(|r| far2(*r, p) < 1e-3) { q.push(p) } }
            if q.len() < 3 || self.m.l > 0 && far2(a[i], a[j]).max(far2(b[i], b[j])) < self.m.pick(0.0, 0.25, 0.5) { continue }
            if !up { q.reverse() }
            self.sheet(mat, &q, z);
        }
    }
    fn sheet(&mut self, mat: &str, q: &[V2], z: f64) {
        let p: Vec<V3> = q.iter().map(|p| at(*p, z)).collect();
        self.m.poly_uv(mat, &p, q, [0.0; 2]);
    }
    fn wall(&mut self, mat: &str, a: &Ring, b: &Ring, za: f64, zb: f64, top: f64, skip: u8) {
        for i in 0..8 {
            if skips(skip, i) { continue }
            let j = (i + 1) % 8;
            let (l, m) = (far2(a[i], a[j]), far2(b[i], b[j]));
            if self.m.l > 0 && l.max(m) < self.m.pick(0.0, 0.25, 0.5) { continue }
            let e = (l - m) / 2.0;
            self.m.quad_uv(mat, at(a[i], za), at(a[j], za), at(b[j], zb), at(b[i], zb), [[0.0, za], [l, za], [l - e, zb], [e, zb]], [l, top]);
        }
    }
    /// The inside of a ring wall: the same faces seen from the middle.
    fn lining(&mut self, mat: &str, a: &Ring, za: f64, zb: f64, skip: u8) {
        for i in 0..8 { if !skips(skip, i) { let j = (i + 1) % 8; self.m.quad(mat, at(a[j], za), at(a[i], za), at(a[i], zb), at(a[j], zb)) } }
    }
    /// Pale stone field with a darker border and joint bands, one flat grid without overlaps.
    fn paving(&mut self, r: Box4, z: f64, step: f64, band: f64, holes: &[Box4]) {
        let step = if self.lean == 2 { step * 1.7 } else { step };
        // far off: one field in the colour of stone and joints together
        if self.m.l == 2 { return self.sheet("Field", &rect(r[0], r[1], r[2], r[3]), z) }
        if self.m.l == 1 {
            // one field, its border, and the joints as strips laid on it; in pieces of 18 m at most, or the test pictures bend
            // the shadows on it (look.rs mixes the corners of a face without perspective)
            if r[2] - r[0] < 1.3 || r[3] - r[1] < 1.3 { return self.sheet("Pave", &rect(r[0], r[1], r[2], r[3]), z) }
            let (p, q) = (rect(r[0], r[1], r[2], r[3]), rect(r[0] + 0.6, r[1] + 0.6, r[2] - 0.6, r[3] - 0.6));
            for k in 0..4 { let j = (k + 1) % 4; self.sheet("Pave", &[p[k], p[j], q[j], q[k]], z) }
            let (w, d, b) = (q[1][0] - q[0][0], q[2][1] - q[1][1], band / 2.0);
            let cut = |o: f64, l: f64| { let n = (l / 18.0).ceil(); (0..n as usize).map(|i| (o + l * i as f64 / n, o + l * (i + 1) as f64 / n)).collect::<Vec<_>>() };
            let (xs, ys) = (cut(q[0][0], w), cut(q[0][1], d));
            for &(x0, x1) in &xs { for &(y0, y1) in &ys { self.sheet("Stone", &rect(x0, y0, x1, y1), z) } }
            let (n, m) = (many(w / step, 1.0), many(d / step, 1.0));
            for i in 1..n { let x = q[0][0] + w * i as f64 / n as f64; for &(y0, y1) in &ys { self.sheet("Pave", &rect(x - b, y0, x + b, y1), z + 0.05) } }
            for i in 1..m { let y = q[0][1] + d * i as f64 / m as f64; for &(x0, x1) in &xs { self.sheet("Pave", &rect(x0, y - b, x1, y + b), z + 0.05) } }
            return;
        }
        let cuts = |a: f64, b: f64| {
            let n = many((b - a - 1.2) / step, 1.0);
            let mut c = vec![(a, a + 0.6, true)];
            let w = (b - a - 1.2) / n as f64;
            for i in 0..n {
                let (p, q) = (a + 0.6 + w * i as f64, a + 0.6 + w * (i + 1) as f64);
                if i > 0 { c.push((p - band / 2.0, p + band / 2.0, true)) }
                c.push((p + if i > 0 { band / 2.0 } else { 0.0 }, q - if i < n - 1 { band / 2.0 } else { 0.0 }, false));
            }
            c.push((b - 0.6, b, true));
            c
        };
        let ys = cuts(r[1], r[3]);
        for (a, b, k) in cuts(r[0], r[2]) { for &(c, d, l) in &ys {
            if holes.iter().any(|h| a > h[0] && b < h[2] && c > h[1] && d < h[3]) { continue }
            self.sheet(if k || l { "Pave" } else { "Stone" }, &[[a, c], [b, c], [b, d], [a, d]], z);
        } }
    }

    // ------------------------------------------------------------ planting
    /// Ragged green strip between plan points a and b, w deep to the left of a->b.
    fn hedge(&mut self, a: V2, b: V2, z: f64, w: f64, h: f64) {
        let l = far2(a, b);
        if l < 0.8 { return }
        let n = many(l / 1.25, 1.0);
        let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        let o = [-d[1], d[0]];
        let mut prev: Option<[V3; 4]> = None;
        let every = 1 + self.lean as usize;
        for i in 0..=n {
            let u = l * i as f64 / n as f64;
            let hh = h * self.r.uniform(0.7, 1.3) * if i == 0 || i == n { 0.55 } else { 1.0 };
            let p = |s: f64, zz: f64| [a[0] + d[0] * u + o[0] * s, a[1] + d[1] * u + o[1] * s, z + zz];
            let cur = [p(0.0, 0.0), p(w * 0.12 + self.r.uniform(-0.06, 0.06), hh * 0.75), p(w * 0.55 + self.r.uniform(-0.1, 0.1), hh), p(w, hh * 0.5)];
            if let Some(q) = prev {
                let m = if self.r.random() < 0.42 { "Leaf2" } else { "Leaf" };
                if self.m.l > 0 || i % every != 0 && i < n { continue }
                let f: &[[usize; 2]] = if self.lean == 2 { &[[0, 2], [2, 3]] } else { &[[0, 1], [1, 2], [2, 3]] };
                for &[a, b] in f { self.m.quad(m, q[a], cur[a], cur[b], q[b]) }
            }
            prev = Some(cur);
        }
        // further off: its average outline in its average colour, from 900 m one slope from its foot to its back
        let p = |q: V2, s: f64, t: f64| [q[0] + o[0] * w * s, q[1] + o[1] * w * s, z + h * t];
        let f: &[[f64; 4]] = self.m.pick(&[], &[[0.0, 0.0, 0.12, 0.75], [0.12, 0.75, 0.55, 1.0], [0.55, 1.0, 1.0, 0.5]], &[[0.0, 0.3, 1.0, 0.9]]);
        for &[s, t, u, v] in f { self.m.quad("Hedge", p(a, s, t), p(b, s, t), p(b, u, v), p(a, u, v)) }
    }
    /// Low crown of leaves: two rings and a cap. `foot`: its lower half shows (a tree's; a tuft's hides among the hedges).
    fn blob(&mut self, c: V3, r: f64, h: f64, mat: &str, k: usize, foot: bool) {
        let a0 = self.r.uniform(0.0, 1.0);
        let mut ring = |rr: f64, z: f64| -> Vec<V3> { (0..k).map(|i| {
            let t = a0 + 2.0 * PI * i as f64 / k as f64;
            let x = c[0] + t.cos() * rr * self.r.uniform(0.85, 1.12);
            [x, c[1] + t.sin() * rr * self.r.uniform(0.85, 1.12), c[2] + z]
        }).collect() };
        let q = [ring(r * 0.55, 0.0), ring(r, h * 0.42), ring(r * 0.62, h * 0.85)];
        if self.m.l > 0 || self.lean == 2 {
            if self.m.l == 2 && r < 1.2 { return }
            if r < if self.m.l == 1 && self.lean == 2 { 1.4 } else { 0.9 } { let b = ngon(c[0], c[1], r * 1.3, 4, a0); for i in 0..4 { self.m.poly(mat, &[at(b[i], c[2]), at(b[(i + 1) % 4], c[2]), [c[0], c[1], c[2] + h * 1.05]]) } return }
            if self.m.near() {
                // four corners, the upper ones turned by half a side, and a tip: round enough for the gardens of a very large one
                let (a, b, tip) = (ngon(c[0], c[1], r * 1.06, 4, a0), ngon(c[0], c[1], r * 0.8, 4, a0 + 0.5), [c[0], c[1], c[2] + h]);
                let (za, zb) = (c[2] + h * 0.16, c[2] + h * 0.72);
                for i in 0..4 {
                    let j = (i + 1) % 4;
                    self.m.poly(mat, &[at(a[i], za), at(a[j], za), at(b[i], zb)]);
                    self.m.poly(mat, &[at(b[i], zb), at(a[j], za), at(b[j], zb)]);
                    self.m.poly(mat, &[at(b[i], zb), at(b[j], zb), tip]);
                }
                return;
            }
            let (a, b) = (ngon(c[0], c[1], r * 1.04, 4, a0), ngon(c[0], c[1], r * 0.72, 4, a0));
            self.m.loft(mat, &a, &b, c[2] + h * 0.12, c[2] + h * 0.94);
            self.sheet(mat, &b, c[2] + h * 0.94);
            return;
        }
        let q = if self.lean > 0 && !foot { &q[1..] } else { &q[..] };
        for w in q.windows(2) { for i in 0..k { let j = (i + 1) % k; self.m.quad(mat, w[0][i], w[0][j], w[1][j], w[1][i]) } }
        let t = &q[q.len() - 1];
        for i in 0..k { self.m.poly(mat, &[t[i], t[(i + 1) % k], [c[0], c[1], c[2] + h]]) }
    }
    /// 0 broad crown of three lobes, 1 slim upright tree, 2 shrub
    fn tree(&mut self, x: f64, y: f64, z: f64, h: f64, kind: u8) {
        let (m, m2) = if self.r.random() < 0.6 { ("Leaf", "Leaf2") } else { ("Leaf2", "Leaf") };
        if kind == 2 { self.blob([x, y, z - 0.05], h * 0.55, h, m, 6, false); return }
        if self.m.near() { self.m.bx("Trunk", x - 0.1, y - 0.1, z, x + 0.1, y + 0.1, z + h * 0.5, "bt") }
        if kind == 1 { self.blob([x, y, z + h * 0.16], h * 0.17, h * 0.84, m, 6, true); return }
        self.blob([x, y, z + h * 0.36], h * 0.33, h * 0.64, m, 7, true);
        let a = self.r.uniform(0.0, 6.28);
        for k in 0..2 {
            let b = a + k as f64 * 2.6;
            self.blob([x + b.cos() * h * 0.2, y + b.sin() * h * 0.2, z + h * (0.33 + 0.07 * k as f64)], h * 0.21, h * 0.4, if k == 1 { m2 } else { m }, 6, true);
        }
    }
    fn bench(&mut self, x: f64, y: f64, z: f64, l: f64, along_x: bool) {
        if self.m.l == 2 { return }
        let (ax, ay) = if along_x { ([1.0, 0.0, 0.0], [0.0, 1.0, 0.0]) } else { ([0.0, 1.0, 0.0], [-1.0, 0.0, 0.0]) };
        if self.m.l == 1 {
            let (p, q) = if along_x { (l / 2.0, 0.27) } else { (0.27, l / 2.0) };
            return self.sheet("Warm", &rect(x - p, y - q, x + p, y + q), z + 0.52);
        }
        if self.lean > 0 {
            let z0 = if self.lean == 2 { 0.0 } else { 0.4 };
            self.m.obox("Warm", [x, y, z + z0], ax, ay, UP, l, 0.55, 0.52 - z0, "b");
            if self.lean == 1 { self.m.obox("Pave", [x, y, z], ax, ay, UP, l * 0.8, 0.4, 0.4, "bt") }
            return;
        }
        self.m.obox("Warm", [x, y, z + 0.4], ax, ay, UP, l, 0.55, 0.12, "");
        for k in [-1.0, 1.0] { self.m.obox("Pave", add([x, y, z], mul(ax, k * l * 0.32)), ax, ay, UP, 0.22, 0.42, 0.4, "bt") }
    }
    fn kerb(&mut self, r: Box4, z: f64, h: f64, i: f64, fill: &str, fz: f64) {
        let (p, q) = (rect(r[0], r[1], r[2], r[3]), rect(r[0] + i, r[1] + i, r[2] - i, r[3] - i));
        // (far off its shrubs are gone: the lawn wears the hedges' green)
        if self.m.l == 2 { return self.sheet(if fill == "Lawn" { "Hedge" } else { fill }, &p, z + fz) }
        self.m.prism("Frame", &p, z, z + h, None, None);
        if self.m.l == 1 && self.lean == 2 { return self.sheet(fill, &p, z + h) }
        // (a lawn lies a hand below its kerb: drawn level with it when that no longer shows)
        let fz = if self.m.l == 1 || self.lean > 0 && fill == "Lawn" { h } else { fz };
        for k in 0..4 {
            let j = (k + 1) % 4;
            self.m.quad("Frame", at(p[k], z + h), at(p[j], z + h), at(q[j], z + h), at(q[k], z + h));
            if fz == h { continue }
            self.m.quad("Frame", at(q[j], z + fz), at(q[k], z + fz), at(q[k], z + h), at(q[j], z + h));
        }
        self.sheet(fill, &q, z + fz);
    }
    /// Raised planter: pale kerb, lawn, clipped hedge on one or two edges, trees of mixed kinds, a bench against the kerb
    /// (`seat` = s n e w).
    fn bed(&mut self, r: Box4, z: f64, trees: usize, h: f64, seat: &str) {
        let [x0, y0, x1, y1] = r;
        let (lx, ly, i) = (x1 - x0, y1 - y0, 0.2);
        if lx.min(ly) < 0.9 { return }
        self.kerb(r, z, 0.5, i, "Lawn", 0.42);
        let c = rect(x0 + i, y0 + i, x1 - i, y1 - i);
        let zz = z + 0.42;
        if lx.min(ly) < 2.4 {
            if lx > ly { self.hedge(c[0], c[1], zz, ly - 2.0 * i, 0.8) } else { self.hedge(c[1], c[2], zz, lx - 2.0 * i, 0.8) }
        } else {
            for k in if self.r.random() < 0.5 { [0, 3] } else { [2, 1] } { self.hedge(c[k], c[(k + 1) % 4], zz, 0.7, 0.75) }
            for _ in 0..((lx * ly / 9.0) as usize).max(1) {
                let (x, y, s) = (self.r.uniform(x0 + 1.1, x1 - 1.1), self.r.uniform(y0 + 1.1, y1 - 1.1), self.r.uniform(0.7, 1.2));
                self.tree(x, y, zz, s, 2);
            }
        }
        for t in 0..trees {
            let f = (t as f64 + 0.5) / trees as f64;
            let sway = lx.min(ly) * 0.16;
            let (tx, ty) = if lx > ly { (x0 + lx * f, (y0 + y1) / 2.0) } else { ((x0 + x1) / 2.0, y0 + ly * f) };
            let slim = (t as i64 + (x0 * 3.0) as i64).rem_euclid(3) == 1;
            let (x, y) = (tx + self.r.uniform(-sway, sway), ty + self.r.uniform(-sway, sway));
            let hh = h * self.r.uniform(0.8, 1.18) * if slim { 1.1 } else { 1.0 };
            self.tree(x, y, zz, hh, slim as u8);
        }
        for q in seat.chars() {
            if "sn".contains(q) && lx > 2.4 { self.bench((x0 + x1) / 2.0, if q == 's' { y0 - 0.42 } else { y1 + 0.42 }, z, (lx * 0.6).min(2.6), true) }
            if "ew".contains(q) && ly > 2.4 { self.bench(if q == 'e' { x1 + 0.42 } else { x0 - 0.42 }, (y0 + y1) / 2.0, z, (ly * 0.6).min(2.6), false) }
        }
    }
    /// Timber terrace with two benches and a tree in a square planter.
    fn deck(&mut self, r: Box4, z: f64) {
        let [x0, y0, x1, y1] = r;
        if self.m.l == 2 { self.sheet("Walk", &rect(x0, y0, x1, y1), z + 0.14) } else { self.m.bx("Walk", x0, y0, z, x1, y1, z + 0.14, "b") }
        let (cx, cy, lx, ly) = ((x0 + x1) / 2.0, (y0 + y1) / 2.0, x1 - x0, y1 - y0);
        self.bed([cx - 0.75, cy - 0.75, cx + 0.75, cy + 0.75], z + 0.14, 0, 4.6, "");
        self.tree(cx, cy, z + 0.5, 3.4, 0);
        for k in [-1.0, 1.0] {
            if lx > ly { self.bench(cx + k * (lx * 0.32).min(2.6), cy, z + 0.14, (ly * 0.7).min(2.2), false) }
            else { self.bench(cx, cy + k * (ly * 0.32).min(2.6), z + 0.14, (lx * 0.7).min(2.2), true) }
        }
    }
    /// Fills a rectangle with beds, timber terraces and (if asked) one long pool, with paths between.
    fn park(&mut self, r: Box4, z: f64, h: f64, cell: f64, path: f64, pool: bool) {
        let (lx, ly) = (r[2] - r[0], r[3] - r[1]);
        if lx.min(ly) < 1.2 { return }
        let (nx, ny) = (many(lx / cell, 1.0), many(ly / (cell * 0.8), 1.0));
        let (cx, cy) = ((lx + path) / nx as f64, (ly + path) / ny as f64);
        for i in 0..nx { for j in 0..ny {
            let (a, b) = (r[0] + cx * i as f64, r[1] + cy * j as f64);
            let (c, d) = (a + cx - path, b + cy - path);
            if pool && i == nx / 2 && j == ny / 2 { self.kerb([a, b, c, d], z, 0.45, 0.35, "Water", 0.3); continue }
            if (i + 2 * j) % 4 == 2 && (c - a).min(d - b) > 2.4 { self.deck([a, b, c, d], z) }
            else { self.bed([a, b, c, d], z, many((c - a).max(d - b) / 3.6, 1.0), h, if c - a > d - b { if (i + j) % 2 == 1 { "sn" } else { "s" } } else { "e" }) }
        } }
    }
    /// Slim handrail round a ring: posts and two rails.
    fn rail(&mut self, p: &Ring, z: f64, h: f64, step: f64) {
        for i in 0..8 {
            let (a, b) = (p[i], p[(i + 1) % 8]);
            let l = far2(a, b);
            if l < 0.5 { continue }
            let u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, 0.0];
            let (o, c) = ([-u[1], u[0], 0.0], lerp2(a, b, 0.5));
            if self.m.l > 0 {
                // the bars alone, without the posts: they show as thin light lines a long way off
                let q = |p: V2, e: f64, h: f64| [p[0] + o[0] * e, p[1] + o[1] * e, z + h];
                self.m.quad("Frame", q(a, -0.05, h), q(b, -0.05, h), q(b, 0.05, h), q(a, 0.05, h));
                for (a, b) in [(a, b), (b, a)] { for (h, t) in [(h, 0.09), (h * 0.5 + 0.05, 0.05)] { self.m.quad("Frame", q(a, 0.0, h - t), q(b, 0.0, h - t), q(b, 0.0, h), q(a, 0.0, h)) } }
                continue;
            }
            self.m.obox("Frame", at(c, z + h - 0.09), u, o, UP, l, 0.1, 0.09, "lr");
            self.m.obox("Frame", at(c, z + h * 0.5), u, o, UP, l, 0.05, 0.05, "lr");
            let k = many(l / step, 1.0);
            for j in 0..k { self.m.obox("Frame", at(lerp2(a, b, j as f64 / k as f64), z), u, o, UP, 0.08, 0.08, h - 0.09, "bt") }
        }
    }

    // ------------------------------------------------------------ the white frame
    /// Leaning column from p to q (points on the outer frame plane), level cuts at both ends, widening into the nodes.
    /// `full`: its back shows too; `end`: it stands at a corner of the volume.
    fn strut(&mut self, p: V3, q: V3, n: V2, full: bool, end: bool) {
        let (w, d, t2, b) = (self.cw, self.cd, [-n[1], n[0]], 0.15);
        if !GOLD || self.m.l > 0 {
            // one straight length: the nodes hide where the script widens it
            let h = w / 2.0 * self.m.pick(1.0, 1.0, 1.15);
            let o = |c: V3, s: f64, e: f64| [c[0] + t2[0] * s - n[0] * e, c[1] + t2[1] * s - n[1] * e, c[2]];
            let (fat, thin) = ([(-h, d), (-h, b), (-h + b, 0.0), (h - b, 0.0), (h, b), (h, d)], [(-h, d), (-h, 0.0), (h, 0.0), (h, d)]);
            // far off only its front and the upper of its two sides, the one that catches the light; it is a little wider for the
            // other, and one slope closes the rest
            let right = (q[0] - p[0]) * t2[0] + (q[1] - p[1]) * t2[1] > 0.0;
            let (to_right, to_left) = ([(-h, d), (-h, 0.0), (h, 0.0)], [(-h, 0.0), (h, 0.0), (h, d)]);
            let s = if self.m.l == 2 && !full { if right { &to_right[..] } else { &to_left[..] } } else if self.lean == 0 && self.m.l < 2 { &fat[..] } else { &thin[..] };
            for k in 0..s.len() {
                // (the backs at the corners show past the glass, from behind: the script leaves them open)
                if k == s.len() - 1 && !full && !end { continue }
                let j = (k + 1) % s.len();
                self.m.quad("Frame", o(p, s[k].0, s[k].1), o(p, s[j].0, s[j].1), o(q, s[j].0, s[j].1), o(q, s[k].0, s[k].1));
            }
            return;
        }
        let cuts: &[(f64, f64)] = if self.slim { &[(0.0, 1.75), (0.05, 1.375), (0.15, 1.0), (0.85, 1.0), (0.95, 1.375), (1.0, 1.75)] } else { &[(0.0, 1.75), (0.11, 1.0), (0.89, 1.0), (1.0, 1.75)] };
        let mut prev: Option<[V3; 6]> = None;
        for &(t, k) in cuts {
            let (c, h) = (lerp(p, q, t), w / 2.0 * k);
            let o = |s: f64, e: f64| [c[0] + t2[0] * s - n[0] * e, c[1] + t2[1] * s - n[1] * e, c[2]];
            let row = [o(-h, d), o(-h, b), o(-h + b, 0.0), o(h - b, 0.0), o(h, b), o(h, d)];
            if let Some(a) = prev { for k in 0..if full { 6 } else { 5 } { let j = (k + 1) % 6; self.m.quad("Frame", a[k], a[j], row[j], row[k]) } }
            prev = Some(row);
        }
    }
    /// Cast steel node over a crossing: an eight sided boss that folds with the frame; su, sd = how far the frame runs
    /// outward per metre going up, going down.
    /// `end`: it stands at a corner, where its back shows.
    #[allow(clippy::too_many_arguments)]
    fn cast(&mut self, p: V2, o: V2, z: f64, su: f64, sd: f64, hb: f64, up: bool, down: bool, end: bool) {
        let t = [-o[1], o[0]];
        let (a, b, ht) = (self.cw * 1.25, self.cw * 1.08, hb + self.cw * 2.4);
        let mut q: Vec<V2> = vec![];
        if down { q.extend([[-b, -ht], [b, -ht]]) }
        q.extend([[a, -hb], [a, hb]]);
        if up { q.extend([[b, ht], [-b, ht]]) }
        q.extend([[-a, hb], [-a, -hb]]);
        if self.m.l == 2 { return }
        if self.m.l == 1 || self.lean == 2 && z > 60.0 {
            // a plate that folds with the frame, seen from both sides at a corner
            let mut e = vec![(0.0, a, ridge(su, sd, hb / ht / 0.95, hb, 0.04))];
            if down { e.insert(0, (-ht * 0.95, b * 0.9, 0.04)) } else { e[0].0 = -hb }
            if up { e.push((ht * 0.95, b * 0.9, 0.04)) } else { e[1].0 = hb }
            let c = |(zz, s, g): (f64, f64, f64), k: f64| { let g = g + if zz > 0.0 { su * zz } else { -sd * zz }; [p[0] + t[0] * s * k + o[0] * g, p[1] + t[1] * s * k + o[1] * g, z + zz] };
            for w in e.windows(2) {
                let f = [c(w[0], -1.0), c(w[0], 1.0), c(w[1], 1.0), c(w[1], -1.0)];
                self.m.quad("Frame", f[0], f[1], f[2], f[3]);
                if end { self.m.quad("Frame", f[3], f[2], f[1], f[0]) }
            }
            return;
        }
        // full depth at the crossing, dying into the legs at both tips
        let ring = |k: f64, e: f64| -> Vec<V3> { q.iter().map(|&[s, zz]| {
            let g = if zz.abs() < ht { e } else { e.min(if e < 0.15 { 0.03 } else { 0.05 }) } + if zz > 0.0 { su * zz } else { -sd * zz };
            [p[0] + t[0] * s * k + o[0] * g, p[1] + t[1] * s * k + o[1] * g, z + zz * (1.0 - (1.0 - k) * 0.6)]
        }).collect() };
        let (r0, r1, f) = (ring(1.0, -0.07), ring(1.0, 0.10), ring(0.8, 0.2));
        let n = q.len();
        // (its thin tips lie on the legs)
        let tip = |i: usize, j: usize| q[i][1].abs() == ht && q[j][1].abs() == ht;
        if self.lean > 0 { for i in 0..n { let j = (i + 1) % n; if !tip(i, j) { self.m.quad("Frame", r0[i], r0[j], f[j], f[i]) } } }
        else { for i in 0..n {
            let j = (i + 1) % n;
            self.m.quad("Frame", r0[i], r0[j], r1[j], r1[i]);
            self.m.quad("Frame", r1[i], r1[j], f[j], f[i]);
        } }
        let k: &[[usize; 4]] = if up && down { &[[0, 1, 2, 7], [7, 2, 3, 6], [6, 3, 4, 5]] } else if down { &[[0, 1, 2, 5], [5, 2, 3, 4]] } else { &[[5, 0, 1, 4], [4, 1, 2, 3]] };
        for q in k { self.m.quad("Frame", f[q[0]], f[q[1]], f[q[2]], f[q[3]]) }
        if end && !GOLD { for q in k { self.m.quad("Frame", r0[q[3]], r0[q[2]], r0[q[1]], r0[q[0]]) } }
    }
    /// The same casting wrapped round a sharp corner.
    #[allow(clippy::too_many_arguments)]
    fn collar(&mut self, c: V2, sx: f64, sy: f64, z: f64, su: f64, sd: f64, hb: f64, up: bool) {
        let (a, b, ht, g, k) = (self.cw * 1.5, self.cw * 1.1, hb + self.cw * 2.2, 0.13, 0.24);
        if self.m.l > 0 { return }
        let mut rows = vec![(-ht, b, 0.03), (-hb, a, g + 0.05), (hb, a, g + 0.05)];
        if self.lean > 0 && up { rows.pop(); rows[1] = (0.0, a, ridge(su, sd, hb / ht, hb, 0.03)) }
        if up { rows.push((ht, b, 0.03)) }
        let r: Vec<(Vec<V2>, f64)> = rows.into_iter().map(|(zz, q, e)| {
            let m = if zz > 0.0 { su * zz } else { -sd * zz };
            let (x, y) = (c[0] + sx * m, c[1] + sy * m);
            let mut p = vec![[x + sx * e, y - sy * q], [x + sx * e, y + sy * (e - k)], [x + sx * (e - k), y + sy * e], [x - sx * q, y + sy * e], [x - sx * q, y - sy * q]];
            if sx * sy <= 0.0 { p.reverse() }
            (p, z + zz)
        }).collect();
        for w in r.windows(2) { self.m.loft("Frame", &w[0].0, &w[1].0, w[0].1, w[1].1) }
        self.cap(&r[r.len() - 1].0, r[r.len() - 1].1, true);
        self.cap(&r[0].0, r[0].1, false);
    }
    fn cap(&mut self, p: &[V2], z: f64, up: bool) {
        let mut q: Vec<V3> = p.iter().map(|p| at(*p, z)).collect();
        if !up { q.reverse() }
        self.m.poly("Frame", &q);
    }
    /// Stone plinth, and a cast shoe that closes round the two legs.
    fn shoe(&mut self, p: V2, o: V2, z: f64, su: f64) {
        let t = [-o[1], o[0]];
        let (w, cd, cw) = (self.cw * 3.1, self.cd, self.cw);
        if self.m.l > 0 { return }
        let q = |zz: f64| [p[0] - o[0] * cd * 0.5, p[1] - o[1] * cd * 0.5, zz];
        self.m.obox("Stone", q(z), v3(t), v3([-o[0], -o[1]]), UP, w, cd + 1.0, 0.38, "b");
        if self.lean == 0 { self.m.obox("Pave", q(z + 0.38), v3(t), v3([-o[0], -o[1]]), UP, w - 0.3, cd + 0.7, 0.14, "b") }
        let rows = [(if self.lean > 0 { 0.38 } else { 0.52 }, cw * 1.35, 0.22), (0.95, cw * 1.35, 0.22), (1.05, cw * 1.2, 0.12), (2.5, cw * 1.12, 0.06)];
        let r: Vec<(Vec<V2>, f64)> = rows.into_iter().map(|(zz, hw, e)| {
            let c = |s: f64, v: f64| [p[0] + t[0] * s + o[0] * (v + su * zz), p[1] + t[1] * s + o[1] * (v + su * zz)];
            (vec![c(-hw, e), c(hw, e), c(hw, -cd - e), c(-hw, -cd - e)], z + zz)
        }).collect();
        for k in 0..3 { if k != 1 || self.lean == 0 { let j = if k == 0 && self.lean > 0 { 2 } else { k + 1 }; self.m.loft("Frame", &r[k].0, &r[j].0, r[k].1, r[j].1) } }
        self.cap(&r[3].0, r[3].1, true);
    }

    // ------------------------------------------------------------ a volume
    #[allow(clippy::too_many_arguments)]
    fn tower(&self, r: Box4, z: Vec<f64>, amp: f64, taper: f64, hide: u8, hidez: f64, bay: Option<f64>, gates: u8) -> Tower {
        let bay = bay.unwrap_or(if self.big { 9.6 } else { 7.0 });
        let (nx, ny) = (many((r[2] - r[0]) / bay, 2.0), many((r[3] - r[1]) / bay, 2.0));
        Tower { r, z, amp, taper, hide, hidez, nx, ny, bx: (r[2] - r[0]) / nx as f64, by: (r[3] - r[1]) / ny as f64, gates, lob: [[0.0; 2]; 8], hc: 3.9, roof: 0.0, court: [0.0; 4], stair: false }
    }
    /// How much there is to draw. From 1 up it is drawn a little simpler at every level (no bevels, half the leaves), at 2
    /// also the planting and the paving of what are then very large gardens, and what stands high up on the frame.
    fn weigh(&mut self, t: &[&Tower]) {
        let n = t.iter().map(|t| (t.nx + t.ny) * t.z.len()).sum::<usize>() + (self.x * self.y / 7.5) as usize;
        self.lean = if GOLD { 0 } else { (n > 140) as u8 + (n > 270) as u8 };
    }
    /// The points on side i (0 S, 1 E, 2 N, 3 W) where columns meet, counter-clockwise.
    fn nodes(&self, s: &Tower, i: usize, ins: f64, pinch: bool) -> Vec<V2> {
        let r = s.ring(ins, pinch);
        let (a, b) = (r[2 * i], r[2 * i + 1]);
        let n = s.bays(i);
        let m = if pinch { n - 1 } else { n };
        let l = far2(a, b);
        let e = if pinch { 0.0 } else { self.cw / 2.0 * 1.75 - 0.12 };
        let d = [(b[0] - a[0]) / l * e, (b[1] - a[1]) / l * e];
        let (a, b) = ([a[0] + d[0], a[1] + d[1]], [b[0] - d[0], b[1] - d[1]]);
        (0..=m).map(|j| lerp2(a, b, j as f64 / m as f64)).collect()
    }
    /// Zigzag of columns between two folds; pa = is the lower fold a pinch.
    #[allow(clippy::too_many_arguments)]
    fn tier(&mut self, s: &Tower, za: f64, ia: f64, pa: bool, zb: f64, ib: f64, hide: u8, full: bool) {
        // (far off the backs at the corners are a pixel here and there, too few to draw but on a small lot; and there, where
        // the bays are very narrow, the next ones show too)
        let far = self.m.l == 2;
        let backs = !far || self.x * self.y < 312.0;
        let end = |e: usize, p: &[V2]| backs && (e == 0 || e == p.len() - 1 || far && far2(p[0], p[1]) < 4.0);
        for (i, (k, o)) in SIDE.into_iter().enumerate() {
            if skips(hide, k) { continue }
            let (lo, hi) = (self.nodes(s, i, ia, pa), self.nodes(s, i, ib, !pa));
            if pa {
                // n points below, n + 1 above; the middle foot is left out over an entrance: the legs either side make a portal
                let g = if za < s.z[1] - 3.0 && za < s.z[0] + 1.0 && skips(s.gates, i) { s.gate(i) } else { None };
                for (j, p) in lo.iter().enumerate() { if g != Some(j) { for e in [j, j + 1] { self.strut(at(*p, za), at(hi[e], zb), o, full, end(e, &hi)) } } }
            } else {
                for (j, q) in hi.iter().enumerate() { for e in [j, j + 1] { self.strut(at(lo[e], za), at(*q, zb), o, full, end(e, &lo)) } }
            }
        }
    }
    /// Beam at a fold with its ledge, planting and soffit.
    #[allow(clippy::too_many_arguments)]
    fn belt(&mut self, s: &Tower, z: f64, ring: &Ring, inner: &Ring, hide: u8, h: f64, hd: f64, plant: bool, soffit: &Ring, tuft: bool) {
        let (a, i) = (off(ring, -0.10), off(ring, self.cd + 0.12));
        let (zt, zb) = (z + h / 2.0, z - h / 2.0);
        // (far off front and top are one slope, which covers the same from above)
        if self.m.l == 2 { self.wall("Frame", &a, &i, zb, zt, 0.0, hide) }
        else { self.wall("Frame", &a, &a, zb, zt, 0.0, hide); self.flat("Frame", &a, &i, zt, hide, true) }
        // (round a roof one sees the ledge from behind too)
        let roof = z == s.z[s.z.len() - 1];
        if self.m.l == 0 || self.m.l == 1 && roof { self.lining("Frame", &i, zt - 0.3, zt, hide) }
        // Closed too on a side against the other volume, or one looks down into the joint: the script leaves it open. (Far
        // off the hedge's slope lies over all but the cut corners.)
        let open = if GOLD { hide } else { 0 };
        self.flat("Stone", &i, inner, zt - 0.3, if self.m.l == 2 && !roof { !CUTS & !hide } else { open }, true);
        if self.m.mid() { self.flat("Soffit", &a, soffit, zb, hide, false) }
        if !plant { return }
        let g = off(ring, self.cd + 0.2);
        let w = 1.25f64.min(0.45f64.max(far2(inner[0], i[0]).min((i[0][1] - inner[0][1]).abs()) - 0.15));
        for k in (0..8).step_by(2) {
            if skips(hide, k) { continue }
            let (p, q, o) = (g[k], g[k + 1], SIDE[k / 2].1);
            self.hedge(p, q, zt - 0.3, w, hd);
            if !tuft { continue }
            let m = many(s.bays(k / 2) as f64 * 1.5, 2.0);
            for j in 0..m {
                let c = lerp2(p, q, (j as f64 + 0.5 + self.r.uniform(-0.2, 0.2)) / m as f64);
                let (r, h) = (self.r.uniform(0.6, 0.85), self.r.uniform(1.5, 2.3));
                let mat = if self.r.random() < 0.5 { "Leaf" } else { "Leaf2" };
                self.blob([c[0] - o[0] * w * 0.55, c[1] - o[1] * w * 0.55, zt - 0.2], r, h, mat, 6, false);
            }
        }
    }
    /// The whole volume. gb, ga: how far the glass stands behind the frame under and over a swelling fold, gp: at a pinch.
    #[allow(clippy::too_many_arguments)]
    fn raise(&mut self, s: &mut Tower, gb: f64, ga: f64, gp: f64, lobby: f64, crown: f64, brim: bool, green: bool) {
        let n = s.z.len();
        for k in 0..n - 1 {
            let (za, zb, pa) = (s.z[k], s.z[k + 1], k % 2 == 0);
            let (ia, ib) = (s.inset(k), s.inset(k + 1));
            let hide = if zb <= s.hidez + 0.1 { s.hide } else { 0 };
            // the glass of a side against the other volume shows beside the lift core (the script leaves it open)
            let shut = if GOLD { hide } else { 0 };
            // (the hall stands far behind the V legs of the foot: their backs show)
            self.tier(s, za + if k == 0 { 0.5 } else { 0.3 }, ia, pa, zb - 0.3, ib, hide, !GOLD && k == 0 && self.m.mid());
            let (ra, rb) = (s.ring(ia, pa), s.ring(ib, !pa));
            if k == 0 {
                // the foot: a tall lobby well behind the V legs
                let deep = (s.r[2] - s.r[0]).min(s.r[3] - s.r[1]);
                let l = off(&ra, if GOLD { lobby } else { lobby.min((deep / 2.0 - s.amp - 1.2).max(1.5)) });
                s.lob = l;
                self.wall("Lobby", &l, &l, za + 0.45, zb, zb, shut);
                self.vol += area(&l) * (zb - za);
                let lp = off(&l, -0.16);
                self.wall("Stone", &lp, &lp, za, za + 0.45, 0.0, hide);
                self.flat("Stone", &lp, &l, za + 0.45, hide, true);
                self.fins(&l, &l, za + 0.4, zb, hide, "Warm", 2.4, 0.16, 0.26);
                s.hc = if zb - za > 9.0 { 4.4 } else { 3.9 };
                for zz in [za + s.hc, za + s.hc + (zb - za - s.hc) * 0.5] {
                    if self.m.l > 0 { break }
                    let t = off(&l, -0.13);
                    self.wall("Warm", &t, &t, zz, zz + 0.26, 0.0, hide);
                    self.flat("Warm", &t, &l, zz + 0.26, hide, true);
                }
                for (i, (q, o)) in SIDE.into_iter().enumerate() {
                    if skips(hide, q) { continue }
                    for (j, p) in self.nodes(s, i, ia, pa).into_iter().enumerate() {
                        if !(skips(s.gates, i) && s.gate(i) == Some(j)) { self.shoe(p, o, za, s.amp / (zb - za)) }
                    }
                }
            } else {
                let (a, b) = (off(&ra, if pa { gp } else { ga }), off(&rb, if pa { gb } else { gp }));
                self.wall("Glass", &a, &b, za + 0.05, zb - 0.2, self.h, shut | CUTS);
                self.corner(&a, &b, za + 0.05, zb - 0.2);
                self.vol += (area(&a) + area(&b)) / 2.0 * (zb - za);
                if self.m.near() { self.fins(&a, &b, za, zb, hide | CUTS, "Mull", 1.75, 0.09, 0.13) }
                self.slabs(&a, &b, za, zb, if self.m.l == 2 { hide } else { shut } | CUTS);
            }
        }
        for k in 1..n - 1 {
            let (pa, hide) = (k % 2 == 0, if s.z[k] <= s.hidez - 0.1 { s.hide } else { 0 });
            let r = s.ring(s.inset(k), pa);
            let so = if k > 1 { off(&r, if pa { gp } else { gb }) } else { s.lob };
            self.belt(s, s.z[k], &r, &off(&r, if pa { gp } else { ga }), hide, if k > 1 { 0.85 } else { 1.3 }, if pa { 0.8 } else { 1.0 }, true, &so, !pa);
            self.castings(s, k, hide, if k > 1 { 0.425 } else { 0.65 }, true);
        }
        // the roof fold
        let (top, ins) = (s.z[n - 1], s.inset(n - 1));
        let r = s.ring(ins, false);
        let so = if n > 2 { off(&r, gb) } else { s.lob };
        self.belt(s, top, &r, &off(&r, 2.0), 0, 1.0, 0.9, crown > 0.0 || green, &so, false);
        s.roof = top + 0.2;
        let q = sq(&off(&r, 2.02));
        self.flat("Stone", &off(&r, 2.0), &q, s.roof, 0, true);
        self.castings(s, n - 1, 0, 0.5, crown > 0.0);
        s.court = [q[0][0], q[0][1], q[1][0], q[4][1]];
        if crown > 0.0 {
            let zt = top + crown;
            self.tier(s, top + 0.4, ins, false, zt, ins, 0, true);
            let c = s.ring(ins, true);
            let (a, b, lo, hi) = (off(&c, -0.12), off(&c, self.cd + 0.25), zt - 0.35, zt + 0.55);
            self.wall("Frame", &a, &a, lo, hi, 0.0, 0);
            self.flat("Frame", &a, &b, hi, 0, true);
            if self.m.mid() { self.flat("Frame", &a, &b, lo, 0, false) }
            self.lining("Frame", &b, lo, hi, 0);
            for (i, (_, o)) in SIDE.into_iter().enumerate() { for p in self.nodes(s, i, ins, true) { self.cast(p, o, zt + 0.08, 0.0, s.amp / crown, 0.42, false, true, true) } }
            if brim { self.brim(s, ins, zt) }
        }
    }
    fn castings(&mut self, s: &Tower, k: usize, hide: u8, hb: f64, up: bool) {
        let pos = |j: usize| s.inset(j) + if j % 2 == 0 { s.amp } else { 0.0 };
        let (z, pa, ins) = (&s.z, k % 2 == 0, s.inset(k));
        let su = if k + 1 < z.len() { (pos(k) - pos(k + 1)) / (z[k + 1] - z[k]) } else { -s.amp / 12.0 };
        let sd = (pos(k) - pos(k - 1)) / (z[k] - z[k - 1]);
        for (i, (q, o)) in SIDE.into_iter().enumerate() {
            if skips(hide, q) { continue }
            let p = self.nodes(s, i, ins, pa);
            for (j, q) in p.iter().enumerate() { let end = j == 0 || j == p.len() - 1; if pa || !end { self.cast(*q, o, z[k], su, sd, hb, up, true, end) } }
        }
        if !pa {
            let r = [s.r[0] + ins, s.r[1] + ins, s.r[2] - ins, s.r[3] - ins];
            for (sx, sy, x, y) in [(1.0, -1.0, r[2], r[1]), (1.0, 1.0, r[2], r[3]), (-1.0, 1.0, r[0], r[3]), (-1.0, -1.0, r[0], r[1])] { self.collar([x, y], sx, sy, z[k], su, sd, hb, up) }
        }
    }
    /// Cut corners: glass with a deep pale band at every floor, so the folded corner reads as stacked balconies.
    fn corner(&mut self, a: &Ring, b: &Ring, za: f64, zb: f64) {
        let n = many((zb - za) / FL, 1.0);
        for i in [1usize, 3, 5, 7] {
            let j = (i + 1) % 8;
            self.wall(if self.m.l == 2 { "SlotFar" } else { "Slot" }, a, b, za, zb, self.h, !(1 << i));
            if self.m.l == 2 { continue }
            let o = norm([if i == 1 || i == 3 { 1.0 } else { -1.0 }, if i == 3 || i == 5 { 1.0 } else { -1.0 }, 0.0]);
            for f in 1..n {
                let (t, u) = ((f as f64 - 0.06) / n as f64, (f as f64 + 0.20) / n as f64);
                let p = |q: usize, t: f64, e: f64| { let c = lerp2(a[q], b[q], t); [c[0] + o[0] * e, c[1] + o[1] * e, za + (zb - za) * t] };
                let (g, h) = (p(i, t, 0.16), p(j, t, 0.16));
                if (g[0] - h[0]).hypot(g[1] - h[1]) < 0.5 { continue }
                let (c, e) = (p(j, u, 0.16), p(i, u, 0.16));
                // further off its face and its top are one slope between the same two lines
                if self.m.l > 0 { self.m.quad("Edge", g, h, p(j, u, -0.02), p(i, u, -0.02)); continue }
                self.m.quad("Edge", g, h, c, e);
                self.m.quad("Edge", e, c, p(j, u, -0.02), p(i, u, -0.02));
                if self.lean == 0 { self.m.quad("Edge", p(i, t, -0.02), p(j, t, -0.02), h, g) }
            }
        }
    }
    /// Crown ring: a level lattice from the beam in to a slim walkway with handrails, reached by a spiral stair.
    fn brim(&mut self, s: &mut Tower, ins: f64, z: f64) {
        let c = s.ring(ins, true);
        let w = ((s.r[3] - s.r[1]) * 0.125).min(2.9) + 0.4;
        // a narrow volume has no room for a walkway round an opening that takes the stair: its crown stays open
        let half = (s.r[2] - s.r[0]).min(s.r[3] - s.r[1]) / 2.0 - ins - s.amp;
        if !GOLD && half < w + 2.65 { return }
        s.stair = true;
        let i = off(&c, w);
        let (j, t) = (off(&i, 1.25), 0.36);
        let top = z + t + 0.12;
        if self.m.l == 2 { self.flat("Walk", &i, &j, top, 0, true); return }
        self.wall("Frame", &i, &i, z - 0.05, top, 0.0, 0);
        let (k, l) = (off(&i, 0.16), off(&j, -0.16));
        self.flat("Frame", &i, &k, top, 0, true);
        self.flat("Frame", &l, &j, top, 0, true);
        self.flat("Walk", &k, &l, z + t + 0.08, 0, true);
        self.flat("Frame", &i, &j, z - 0.05, 0, false);
        self.lining("Frame", &j, z - 0.05, top, 0);
        self.rail(&off(&j, -0.08), top, 1.05, 2.4);
        for (k, _) in SIDE.iter().enumerate() {
            let p = self.nodes(s, k, ins, true);
            let (a, b, m) = (i[2 * k], i[2 * k + 1], p.len());
            for (n, p) in p.iter().enumerate() { for e in [n, n + 1] {
                let e = lerp2(a, b, e as f64 / m as f64);
                let u = norm([e[0] - p[0], e[1] - p[1], 0.0]);
                if self.m.l == 1 { let (p, n) = (*p, [-u[1] * 0.24, u[0] * 0.24]); self.m.quad("Frame", [p[0] - n[0], p[1] - n[1], z + t - 0.04], [e[0] - n[0], e[1] - n[1], z + t - 0.04], [e[0] + n[0], e[1] + n[1], z + t - 0.04], [p[0] + n[0], p[1] + n[1], z + t - 0.04]); continue }
                self.m.obox("Frame", at(lerp2(*p, e, 0.5), z + 0.02), u, [-u[1], u[0], 0.0], UP, far2(*p, e), 0.4, t - 0.06, "lr");
            } }
        }
        // spiral stair against the west side of the walkway
        let (r, z0) = (1.25, s.roof);
        let (x, y) = (j[7][0] + r + 0.12, (j[7][1] + j[6][1]) / 2.0 + (j[6][1] - j[7][1]) * 0.22);
        let n = many((top - z0) / 0.21, 12.0);
        self.m.prism("Frame", &ngon(x, y, 0.14, 6, 0.0), z0, top + 1.0, Some("Frame"), None);
        let mut prev: Option<(V2, f64)> = None;
        for k in 0..=n {
            let a = PI + (k as f64 - n as f64) * 2.0 * PI / 17.0;
            let zz = z0 + (top - z0) * k as f64 / n as f64;
            let u = [a.cos(), a.sin(), 0.0];
            if 0 < k && k < n && self.m.near() { self.m.obox("Soffit", [x + u[0] * 0.66, y + u[1] * 0.66, zz - 0.1], u, [-u[1], u[0], 0.0], UP, 1.05, 0.36, 0.1, if self.lean > 0 { "lrfk" } else { "l" }) }
            let e = [x + u[0] * r, y + u[1] * r];
            if k % if self.m.l == 1 { 3 } else { 1 + self.lean.min(1) as usize } != 0 && k < n { continue }
            if let (Some((q, zq)), 1) = (prev, self.m.l) { for (a, b) in [(at(q, zq - 0.1), at(e, zz - 0.1)), (at(e, zz - 0.1), at(q, zq - 0.1))] { self.m.poly("Soffit", &[[x, y, zz - 0.1], a, b]) } }
            if let Some((q, zq)) = prev { for (lo, hi) in [(-0.28, 0.12), (0.92, 1.02)] {
                if self.m.l == 1 && lo > 0.0 { continue }
                self.m.quad("Frame", at(q, zq + lo), at(e, zz + lo), at(e, zz + hi), at(q, zq + hi));
                self.m.quad("Frame", at(e, zz + lo), at(q, zq + lo), at(q, zq + hi), at(e, zz + hi));
            } }
            prev = Some((e, zz));
        }
        self.m.bx("Walk", j[7][0] - 0.02, y - 0.6, top - 0.12, x - 0.1, y + 0.6, top - 0.02, "l");
    }
    /// Upright glazing bars: three faces each.
    #[allow(clippy::too_many_arguments)]
    fn fins(&mut self, a: &Ring, b: &Ring, za: f64, zb: f64, hide: u8, mat: &str, step: f64, w: f64, d: f64) {
        if self.m.l == 2 { return }
        for i in 0..8 {
            if skips(hide, i) { continue }
            let j = (i + 1) % 8;
            let ll = far2(a[i], a[j]);
            let l = ll.max(far2(b[i], b[j]));
            if l < 1.5 { continue }
            let ll = if ll == 0.0 { 1.0 } else { ll };
            let u = [(a[j][0] - a[i][0]) / ll, (a[j][1] - a[i][1]) / ll, 0.0];
            let (r, q) = (mul(u, w / 2.0), mul([u[1], -u[0], 0.0], d));
            let n = many(l / if self.lean == 2 { step * 1.35 } else { step }, 1.0);
            for k in 0..=n {
                if self.m.l == 1 && (k == 0 || k == n) { continue }
                let f = k as f64 / n as f64;
                let (p, t) = (at(lerp2(a[i], a[j], f), za + 0.1), at(lerp2(b[i], b[j], f), zb - 0.3));
                let (pq, tq) = (add(p, q), add(t, q));
                if self.m.l == 1 || self.lean == 2 && za > 60.0 { let r = mul(r, 1.8); self.m.quad(mat, sub(pq, r), add(pq, r), add(tq, r), sub(tq, r)); continue }
                if !GOLD && mat == "Mull" {
                    // the bars between the panes are as thick as a hand: a wedge of two faces will do
                    self.m.quad(mat, pq, add(p, r), add(t, r), tq);
                    self.m.quad(mat, sub(p, r), pq, tq, sub(t, r));
                    continue;
                }
                self.m.quad(mat, sub(pq, r), add(pq, r), add(tq, r), sub(tq, r));
                self.m.quad(mat, add(pq, r), add(p, r), add(t, r), add(tq, r));
                self.m.quad(mat, sub(p, r), sub(pq, r), sub(tq, r), sub(t, r));
            }
        }
    }
    /// The pale edge of every floor between two folds.
    fn slabs(&mut self, a: &Ring, b: &Ring, za: f64, zb: f64, hide: u8) {
        let n = round_even((zb - za) / FL) as usize;
        for f in 1..n {
            let t = f as f64 / n as f64;
            let (z, h) = (za + (zb - za) * t, 0.17);
            let mut pi = *a;
            for i in 0..8 { pi[i] = lerp2(a[i], b[i], t) }
            let p = off(&pi, -0.15);
            for i in 0..8 {
                if skips(hide, i) { continue }
                let j = (i + 1) % 8;
                // further off its face and its top are one slope
                if self.m.l > 0 { self.m.quad("Edge", at(p[i], z - h), at(p[j], z - h), at(pi[j], z + h), at(pi[i], z + h)); continue }
                self.m.quad("Edge", at(p[i], z - h), at(p[j], z - h), at(p[j], z + h), at(p[i], z + h));
                self.m.quad("Edge", at(p[i], z + h), at(p[j], z + h), at(pi[j], z + h), at(pi[i], z + h));
            }
        }
    }

    // ------------------------------------------------------------ the street
    /// Entrance: a portal between two leaning legs, thin white canopy, warm lit surround with revolving doors, steps,
    /// lamps, planters.
    fn door(&mut self, s: &Tower, i: usize) {
        let o = SIDE[i].1;
        let d = [-o[1], o[0]];
        let (l, f, g) = (s.lob, self.nodes(s, i, 0.0, true), self.nodes(s, i, s.inset(1), false));
        let (mut hc, z, bz) = (s.hc, s.z[0], s.z[1] - s.z[0]);
        let (l0, l1, r0, r1) = match s.gate(i) { Some(m) => (f[m - 1], g[m], f[m + 1], g[m + 1]), None => { let m = f.len() / 2 - 1; (f[m], g[m + 1], f[m + 1], g[m + 1]) } };
        let u_ = |p: V2| p[0] * d[0] + p[1] * d[1];
        let v_ = |p: V2| p[0] * o[0] + p[1] * o[1];
        let (uc, vl) = ((u_(l0) + u_(r0)) / 2.0, v_(l[2 * i]));
        let (dist, lot) = (v_(f[0]) - vl, v_(g[0]) - vl);
        let gap = |hc: f64| { let t = (hc + 0.6) / bz; u_(lerp2(r0, r1, t)) - u_(lerp2(l0, l1, t)) - self.cw * 1.5 };
        let gnd = u_(r0) - u_(l0);
        let mut wc = gap(hc).min(12.5);
        let (mut pw, mut jamb, mut head) = ((wc - 1.0).min(8.6), 0.45, 0.6);
        // A gable of two legs has no room for a revolving door (the script's is wider than its frame): there the canopy
        // hangs lower, where the legs stand further apart, over a slim frame with swing doors.
        let slim = !GOLD && pw < 3.4;
        if slim {
            hc = 3.35;
            wc = gap(hc);
            (pw, jamb, head) = (wc - 0.4, 0.25, 0.4);
            if pw < 1.6 { return self.skirt(s, i, z + 0.12) }
        }
        let at_ = |u: f64, v: f64, zz: f64| [d[0] * (uc + u) + o[0] * (vl + v), d[1] * (uc + u) + o[1] * (vl + v), z + zz];
        let (ax, ay) = (v3(d), v3([-o[0], -o[1]]));
        let bx = |m: &mut Mesh, mat: &str, u0: f64, u1: f64, v0: f64, v1: f64, z0: f64, z1: f64, skip: &str| m.obox(mat, at_((u0 + u1) / 2.0, (v0 + v1) / 2.0, z0), ax, ay, UP, u1 - u0, v1 - v0, z1 - z0, skip);
        // canopy: a thin white blade, thicker at the wall, warm underneath, lights in it
        let (a, v0, v1, zf, zb) = (wc / 2.0, 0.05, lot + 0.45, hc + 0.2, hc + 0.5);
        for q in [[(-a, v1, zf), (a, v1, zf), (a, v0, zb), (-a, v0, zb)], [(-a, v1, hc), (a, v1, hc), (a, v1, zf), (-a, v1, zf)], [(a, v1, hc), (a, v0, hc), (a, v0, zb), (a, v1, zf)], [(-a, v0, hc), (-a, v1, hc), (-a, v1, zf), (-a, v0, zb)]] {
            let q = q.map(|p| at_(p.0, p.1, p.2));
            self.m.quad("Frame", q[0], q[1], q[2], q[3]);
        }
        if self.m.near() { self.m.quad("Warm", at_(-a, v0, hc), at_(a, v0, hc), at_(a, v1, hc), at_(-a, v1, hc)) }
        let k = if self.m.near() { many(wc / 2.2, 2.0) } else { 0 };
        for j in 0..k {
            let u = (j as f64 + 0.5) / k as f64 * wc - a;
            for v in [v1 * 0.45, v1 * 0.82] { self.m.quad("Glow", at_(u - 0.2, v - 0.2, hc - 0.03), at_(u + 0.2, v - 0.2, hc - 0.03), at_(u + 0.2, v + 0.2, hc - 0.03), at_(u - 0.2, v + 0.2, hc - 0.03)) }
        }
        for k in [-1.0, 1.0] { for u in [a * 0.42, a * 0.9] {
            // hangers back to the glass hall
            let (p, e) = (at_(k * u, v1 * 0.78, hc + 0.25), at_(k * u, 0.2, hc + (bz - hc) * 0.5 + 0.1));
            let w = norm(sub(e, p));
            let l = dot(sub(e, p), sub(e, p)).sqrt();
            self.m.obox("Frame", p, ax, norm(cross(w, ax)), w, 0.11, 0.11, l, "bt");
        } }
        // surround and doors
        let (fl, p) = (0.45, pw / 2.0);
        if self.m.mid() {
        bx(self.m, "Warm", -p, -p + jamb, 0.05, 0.95, fl, hc - 0.02, "bk");
        bx(self.m, "Warm", p - jamb, p, 0.05, 0.95, fl, hc - 0.02, "bk");
        bx(self.m, "Warm", -p + jamb, p - jamb, 0.05, 0.95, hc - head, hc - 0.02, "tklr");
        let e = jamb - 0.05;
        self.m.quad("Glow", at_(-p + e, 0.1, fl), at_(p - e, 0.1, fl), at_(p - e, 0.1, hc - head + 0.05), at_(-p + e, 0.1, hc - head + 0.05));
        }
        if self.m.near() {
        if !slim { bx(self.m, "Warm", -p + 0.45, p - 0.45, 0.12, 0.4, 2.95, 3.12, "klr") }
        let r = 1.12;
        let drums: Vec<f64> = if slim { vec![] } else if pw > 6.4 { vec![-p * 0.42, p * 0.42] } else { vec![0.0] };
        for &u in &drums {
            let mut k: Vec<V2> = (0..12).map(|j| { let t = 2.0 * PI * j as f64 / 12.0; let c = at_(u + r * t.cos(), 1.0 - r * t.sin(), 0.0); [c[0], c[1]] }).collect();
            if (0..12).map(|j| { let i = (j + 1) % 12; k[j][0] * k[i][1] - k[i][0] * k[j][1] }).sum::<f64>() < 0.0 { k.reverse() }
            self.m.prism("Door", &k, z + fl, z + 2.75, None, None);
            let c = at_(u, 1.0, 0.0);
            let grow = |g: V2, f: f64| [c[0] + (g[0] - c[0]) * f, c[1] + (g[1] - c[1]) * f];
            let k2: Vec<V2> = k.iter().map(|g| grow(*g, 1.08)).collect();
            self.m.prism("Frame", &k2, z + 2.72, z + 3.1, Some("Frame"), None);
            for g in k.iter().step_by(2) { self.m.obox("Warm", at(grow(*g, 1.01), z + fl), ax, ay, UP, 0.12, 0.12, 2.28, "bt") }
        }
        let mut marks = vec![-p + jamb];
        for &u in &drums { marks.extend([u - r - 0.05, u + r + 0.05]) }
        marks.push(p - jamb);
        marks.sort_by(|a, b| a.partial_cmp(b).unwrap());
        for g in marks.chunks(2) {
            // swing doors between the drums
            let k = many((g[1] - g[0]) / 1.05, 1.0);
            let w = (g[1] - g[0]) / k as f64;
            for j in 0..k {
                let x = g[0] + w * j as f64;
                self.m.quad("Door", at_(x + 0.09, 0.2, fl + 0.1), at_(x + w - 0.09, 0.2, fl + 0.1), at_(x + w - 0.09, 0.2, 2.85), at_(x + 0.09, 0.2, 2.85));
                bx(self.m, "Warm", x, x + 0.1, 0.12, 0.34, fl, 2.95, "bkt");
                bx(self.m, "Frame", x + w * 0.72, x + w * 0.72 + 0.07, 0.24, 0.36, 1.2, 2.2, "k");
            }
        }
        bx(self.m, "Stone", -p - 0.5, p + 0.5, -0.1, 2.45, 0.05, fl, "bk");
        }
        if self.m.mid() { bx(self.m, "Stone", -p - 0.85, p + 0.85, -0.1, 2.85, 0.05, 0.285, "bk") }
        // lamps and planters in the portal
        for k in [-1.0, 1.0] {
            let c = at_(k * (p + 1.35), dist + 0.1, 0.1);
            for (mat, z0, w, h, skip) in [("Pave", 0.0, 0.5, 0.3, "b"), ("Frame", 0.3, 0.16, 2.5, "b"), ("Glow", 2.8, 0.36, 0.55, "b"), ("Frame", 3.35, 0.5, 0.1, "")] { if self.m.near() && !slim { self.m.obox(mat, add(c, [0.0, 0.0, z0]), ax, ay, UP, w, w, h, skip) } }
            let (u0, u1) = (p + 1.1, gnd / 2.0 + 0.6);
            if u1 - u0 > 1.7 {
                let (a, b) = (at_(k * u0, 0.55, 0.0), at_(k * u1, 1.75, 0.0));
                self.bed([a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1])], z + 0.1, 0, 4.6, "");
                let c = at_(k * (u0 + u1) / 2.0, 1.15, 0.0);
                self.tree(c[0], c[1], z + 0.5, 4.2, 1);
            }
        }
    }
    /// Planters along the glass hall where there is no door.
    fn skirt(&mut self, s: &Tower, i: usize, z: f64) {
        let o = SIDE[i].1;
        let d = [-o[1], o[0]];
        let f = self.nodes(s, i, 0.0, true);
        let vl = s.lob[2 * i][0] * o[0] + s.lob[2 * i][1] * o[1];
        let u_ = |p: V2| p[0] * d[0] + p[1] * d[1];
        for w in f.windows(2) {
            let p = |u: f64, v: f64| [d[0] * u + o[0] * (vl + v), d[1] * u + o[1] * (vl + v)];
            let (a, b) = (p(u_(w[0]) + 1.3, 0.5), p(u_(w[1]) - 1.3, 1.55));
            self.bed([a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1])], z, 0, 4.6, "");
        }
    }
    /// Paving to the lot line; corner trees stand under the swelling frame.
    fn street(&mut self, zc: f64) {
        let (x, y) = (self.x, self.y);
        for g in edges(&rect(-x, -y, x, y)) {
            let b = [g.a[0] + g.d[0] * g.l, g.a[1] + g.d[1] * g.l];
            self.m.quad("Pave", at(g.a, 0.0), at(b, 0.0), at(b, 0.12), at(g.a, 0.12));
        }
        self.paving([-x, -y, x, y], 0.12, 3.9, 0.26, &[[-x + 5.0, -y + 5.0, x - 5.0, y - 5.0]]);
        for (sx, sy) in [(1.0, 1.0), (-1.0, 1.0), (-1.0, -1.0), (1.0, -1.0)] {
            let c = [sx * (x - zc), sy * (y - zc)];
            let (k, k2) = (ngon(c[0], c[1], 1.15, self.m.pick(10, 6, 4), 0.0), ngon(c[0], c[1], 0.92, 10, 0.0));
            if self.m.mid() { self.m.prism("Frame", &k, 0.12, 0.62, None, None) }
            self.sheet("Lawn", if self.m.near() { &k2 } else { &k }, if self.m.near() { 0.56 } else { 0.62 });
            for i in 0..self.m.pick(10, 0, 0) {
                let j = (i + 1) % 10;
                self.m.quad("Frame", at(k[i], 0.62), at(k[j], 0.62), at(k2[j], 0.62), at(k2[i], 0.62));
                self.m.quad("Frame", at(k2[j], 0.56), at(k2[i], 0.56), at(k2[i], 0.62), at(k2[j], 0.62));
            }
            if (sx, sy) != (1.0, -1.0) { self.tree(c[0], c[1], 0.56, 5.2, 0) } else { self.blob(at(c, 0.5), 0.75, 1.5, "Leaf", 6, false) }
            self.blob([c[0] + 0.5, c[1] - 0.4, 0.5], 0.45, 0.8, "Leaf2", 6, false);
            self.blob([c[0] - 0.5, c[1] - 0.3, 0.5], 0.42, 0.7, "Leaf", 6, false);
        }
    }

    // ------------------------------------------------------------ between the volumes, and on top
    /// Hedge with taller tufts between a and b, back of it towards the building.
    fn planted_edge(&mut self, a: V2, b: V2, z: f64, o: V2, w: f64) {
        self.hedge(a, b, z, w, 0.9);
        let n = many(far2(a, b) / 2.4, 1.0);
        for k in 0..n {
            let p = lerp2(a, b, (k as f64 + 0.5) / n as f64);
            let h = self.r.uniform(1.5, 2.2);
            self.blob([p[0] - o[0] * w * 0.5, p[1] - o[1] * w * 0.5, z], 0.7, h, if k % 2 == 1 { "Leaf2" } else { "Leaf" }, 6, false);
        }
    }
    /// Between tower and shoulder: a pale core with a glass lift shaft, closed at every fold by a planted deck.
    #[allow(clippy::too_many_arguments)]
    fn link(&mut self, yj: f64, g: f64, amp: f64, s: &Tower, t: &Tower, ztop: f64, ks: usize) {
        let xs = self.x - 4.3;
        for k in [-1.0, 1.0] {
            let p = |x: f64, y: f64| [k * x, y];
            let o = [k, 0.0];
            let (ax, ay) = (v3([-o[1], o[0]]), v3([-o[0], -o[1]]));
            let nf = (ztop / FL) as usize;
            let (a, b) = if k > 0.0 { (p(xs, yj - 5.0), p(xs, yj + 5.0)) } else { (p(xs, yj + 5.0), p(xs, yj - 5.0)) };
            self.m.quad("Mull", at(a, 0.0), at(b, 0.0), at(b, ztop), at(a, ztop));
            if self.m.l == 1 { for s in [-1.0, 1.0] { self.m.obox("Soffit", at(p(xs + 0.06, yj + s * 2.12), 0.0), ax, ay, UP, 2.1, 0.14, ztop, "bktlr") } }
            if self.m.near() { for f in 0..nf { for s in [-1.0, 1.0] { self.m.obox("Soffit", at(p(xs + 0.06, yj + s * 2.12), f as f64 * FL + 0.12), ax, ay, UP, 2.1, 0.14, FL - 0.16, "bklr") } } }
            let (w, dp) = (1.8, 1.5);
            self.m.obox(if self.m.l == 2 { "SlotFar" } else { "Slot" }, at(p(xs + dp / 2.0 + 0.02, yj), 0.0), ax, ay, UP, w, dp, ztop, "bkt");
            for s in [-1.0, 1.0] { self.m.obox("Frame", at(p(xs + dp, yj + s * w / 2.0), 0.0), ax, ay, UP, 0.2, 0.2, ztop, "bt") }
            for f in 1..=nf { if self.m.mid() { self.m.obox("Edge", at(p(xs + dp / 2.0 + 0.05, yj), f as f64 * FL - 0.14), ax, ay, UP, w + 0.06, dp + 0.02, 0.28, if self.m.l == 1 { "kbtlr" } else { "kbt" }) } }
            // lift cars
            for q in if k > 0.0 { &[0.13, 0.47, 0.78][..] } else { &[0.3, 0.62][..] } {
                let f = (nf as f64 * q).floor();
                if self.m.l == 2 { break }
                self.m.obox("Warm", at(p(xs + dp + 0.06, yj), f * FL + 0.42), ax, ay, UP, w - 0.5, 0.12, 2.4, "kb");
                self.m.obox("Glow", at(p(xs + dp + 0.14, yj), f * FL + 0.62), ax, ay, UP, w - 0.8, 0.06, 1.9, "kb");
            }
            for j in 1..ks {
                let (z, hb) = (t.z[j], if j > 1 { 0.425 } else { 0.65 });
                let (lo, hi) = (z - hb + 0.08, z + hb - 0.38);
                let (cs, ct) = (s.by * 0.5 - amp, t.by * 0.5 - amp);
                let (x1, e) = (self.x - amp, 0.45);
                let mut poly = if j % 2 == 0 {
                    vec![p(xs - 0.1, yj - g - amp - e), p(x1 - (s.bx * 0.5 - amp), yj - g - amp - e), p(x1 - 0.25, yj - g - amp - cs + 0.25 - e * 0.4), p(x1 - 0.25, yj + g + amp + ct - 0.25 + e * 0.4), p(x1 - (t.bx * 0.5 - amp), yj + g + amp + e), p(xs - 0.1, yj + g + amp + e)]
                } else { vec![p(xs - 0.1, yj - g - 0.36), p(self.x - 0.45, yj - g - 0.36), p(self.x - 0.45, yj + g + 0.36), p(xs - 0.1, yj + g + 0.36)] };
                if k < 0.0 { poly.reverse() }
                self.m.prism("Frame", &poly, lo, hi, Some("Stone"), if self.m.mid() { Some("Soffit") } else { None });
                if j % 2 == 1 { continue }
                let (x, y0, y1) = (x1 - 0.25, yj - g - amp - cs + 0.4, yj + g + amp + ct - 0.4);
                self.m.obox("Frame", at(p(x - 0.12, (y0 + y1) / 2.0), hi - 0.02), ax, ay, UP, y1 - y0, 0.2, 0.42, "b");
                let (a, b) = if k > 0.0 { (p(x - 0.25, y0 + 0.3), p(x - 0.25, y1 - 0.3)) } else { (p(x - 0.25, y1 - 0.3), p(x - 0.25, y0 + 0.3)) };
                self.planted_edge(a, b, hi, o, 1.1);
                let c = p(x - 1.0, yj);
                self.tree(c[0], c[1], hi, 3.6, 0);
            }
        }
    }
    /// Planted bridge between the two towers at a fold.
    fn bridge(&mut self, xa: f64, xb: f64, y: f64, z: f64, w: f64) {
        let (y0, y1, i) = (y - w / 2.0, y + w / 2.0, 0.25);
        self.m.prism("Frame", &rect(xa, y0, xb, y1), z - 0.55, z + 0.22, None, Some("Soffit"));
        self.m.prism("Frame", &rect(xa, y0, xb, y0 + i), z + 0.22, z + 0.62, Some("Frame"), None);
        self.m.prism("Frame", &rect(xa, y1 - i, xb, y1), z + 0.22, z + 0.62, Some("Frame"), None);
        self.m.quad("Walk", [xa, y0 + i, z + 0.22], [xb, y0 + i, z + 0.22], [xb, y1 - i, z + 0.22], [xa, y1 - i, z + 0.22]);
        self.planted_edge([xa + 0.2, y0 + i], [xb - 0.2, y0 + i], z + 0.24, [0.0, -1.0], 1.0);
        self.planted_edge([xb - 0.2, y1 - i], [xa + 0.2, y1 - i], z + 0.24, [0.0, 1.0], 1.0);
        // leaning struts below, the same V as the frame
        for yy in [y0 + 0.3, y1 - 0.3] { for k in [-1.0, 1.0] {
            let (p, q) = ([(xa + xb) / 2.0 + k * 0.3, yy, z - 0.5], [if k > 0.0 { xb - 0.2 } else { xa + 0.2 }, yy, z - 3.4]);
            let (u, x) = (norm(sub(q, p)), [0.0, -k, 0.0]);
            let l = dot(sub(q, p), sub(q, p)).sqrt();
            self.m.obox("Frame", p, x, norm(cross(u, x)), u, 0.35, 0.35, l, "bt");
        } }
    }
    /// Roof garden of a tower: paved court, green roofed pavilion with timber fins and a long skylight, beds, terraces and
    /// trees round it.
    fn garden(&mut self, t: &Tower) {
        let ([x0, y0, x1, y1], z, h) = (t.court, t.roof, 4.6);
        self.paving(t.court, z, 3.6, 0.26, &[]);
        let (x0, y0, x1, y1) = (x0 + 0.75, y0 + 0.75, x1 - 0.75, y1 - 0.75);
        let (lx, ly) = (x1 - x0, y1 - y0);
        let (mut a, mut b) = ((lx * 0.23).min(6.5), (ly * 0.21).min(6.5));
        if lx.min(ly) < 8.0 { (a, b) = if lx > ly { (lx * 0.26, ly * 0.24) } else { (lx * 0.24, ly * 0.26) } }
        let (cx, cy, hh) = ((x0 + x1) / 2.0, (y0 + y1) / 2.0, 3.4);
        self.m.bx(if self.m.l == 2 { "Hall" } else { "Door" }, cx - a + 0.25, cy - b + 0.25, z, cx + a - 0.25, cy + b - 0.25, z + hh, "bt");
        for g in edges(&rect(cx - a, cy - b, cx + a, cy + b)) {
            let n = many(g.l / 0.8, 3.0);
            for k in 0..=n {
                if 0 < k && k < n && (k as f64 - n as f64 / 2.0).abs() < 1.0 { continue } // way in
                let f = g.l * k as f64 / n as f64;
                self.m.obox("Warm", [g.a[0] + g.d[0] * f, g.a[1] + g.d[1] * f, z], v3(g.d), v3([-g.o[0], -g.o[1]]), UP, self.m.pick(0.16, 0.36, 0.16), 0.36, hh, if self.m.l == 1 { "btklr" } else { "btk" });
            }
        }
        let (p, q) = (rect(cx - a - 0.6, cy - b - 0.6, cx + a + 0.6, cy + b + 0.6), rect(cx - a - 0.1, cy - b - 0.1, cx + a + 0.1, cy + b + 0.1));
        self.m.prism("Frame", &p, z + hh, z + hh + 0.4, None, Some("Frame"));
        let zz = z + hh + 0.38;
        for k in 0..4 { let j = (k + 1) % 4; self.m.quad("Frame", at(p[k], z + hh + 0.4), at(p[j], z + hh + 0.4), at(q[j], z + hh + 0.4), at(q[k], z + hh + 0.4)) }
        self.sheet("Lawn", &q, zz);
        for k in 0..4 { self.hedge(q[k], q[(k + 1) % 4], zz, (b * 0.35).min(0.9), 0.6) }
        // skylight
        let (p, q) = if a >= b { (a * 0.6, b * 0.3) } else { (a * 0.3, b * 0.6) };
        let k = rect(cx - p, cy - q, cx + p, cy + q);
        self.m.prism("Frame", &k, zz, zz + 0.5, None, None);
        let e = zz + 0.5 + p.min(q) * 0.8;
        let v: Vec<V3> = k.iter().map(|u| at(*u, zz + 0.5)).collect();
        let (u, w) = if a >= b { ([cx - p * 0.82, cy, e], [cx + p * 0.82, cy, e]) } else { ([cx, cy - q * 0.82, e], [cx, cy + q * 0.82, e]) };
        if a >= b { for f in [&[v[0], v[1], w, u][..], &[v[1], v[2], w], &[v[2], v[3], u, w], &[v[3], v[0], u]] { self.m.poly("Sky", f) } }
        else { for f in [&[v[0], v[1], u][..], &[v[1], v[2], w, u], &[v[2], v[3], w], &[v[3], v[0], u, w]] { self.m.poly("Sky", f) } }
        // four strips round the pavilion, paths between them
        let g = 1.5;
        self.park([x0 + 0.3, y0 + 0.3, x1 - 0.3, cy - b - 0.6 - g], z, h, 7.5, 1.5, lx.min(ly) > 17.0);
        self.park([x0 + 0.3, cy + b + 0.6 + g, x1 - 0.3, y1 - 0.3], z, h, 7.5, 1.5, false);
        self.park([cx + a + 0.6 + g, cy - b - 0.6, x1 - 0.3, cy + b + 0.6], z, h, 7.5, 1.5, false);
        if t.stair { self.bench(x0 + 1.2, cy - b * 0.5, z, 1.8, false) } else { self.park([x0 + 0.3, cy - b - 0.6, cx - a - 0.6 - g, cy + b + 0.6], z, h, 7.5, 1.5, false) }
    }

    // ------------------------------------------------------------ the two compositions
    /// Fold heights in whole floors: a foot tier, then an even number of tiers that get shorter going up.
    fn folds(&self, z0: f64, foot: f64, roof: f64) -> Vec<f64> {
        let step = if self.big { 6.6 } else { 5.6 };
        let a = round_even(z0 / FL) + foot;
        // (never fewer than four tiers, or the lower volume ends as high as the tower)
        let n = 2 * many((roof - a) / (2.0 * step), if GOLD || roof - a < 8.0 { 1.0 } else { 2.0 });
        let e = 0.24 * (n as f64 / 8.0).min(1.0);
        let g: Vec<f64> = (0..n).map(|k| 1.0 + e - 2.0 * e * k as f64 / (n - 1) as f64).collect();
        let sum: f64 = g.iter().sum();
        let mut z = vec![z0];
        z.extend((0..=n).map(|k| FL * round_even(a + (roof - a) * g[..k].iter().sum::<f64>() / sum)));
        z
    }
    /// One tower with a lower shoulder in front, sharing every fold, tied by a lift core and planted decks.
    fn shoulder(&mut self) {
        let (x, y, topf, crown) = (self.x, self.y, self.n - 1.0, 3.4 * FL);
        let z = self.folds(0.0, if self.n >= 40.0 { 4.0 } else { 3.0 }, topf);
        let n = z.len() - 1;
        let ks = 1 + 2 * many((n - 1) as f64 * 0.56 / 2.0, 1.0);
        // where they meet: the shoulder takes 36 % of the depth, on a shallow lot what a floor needs
        let front = if GOLD { self.d * 0.36 } else { (self.d * 0.36).max(9.0f64.min(self.d * 0.45)) };
        let (yj, g, amp, zk) = (-y + front, 0.4, 1.2, z[ks]);
        let zs = z[..=ks].to_vec();
        let mut t = self.tower([-x, yj + g, x, y], z, amp, 0.5, 1, zk, None, 0b0010);
        let mut s = self.tower([-x, -y, x, yj - g], zs, amp, 0.0, 1 << 4, zk + 1.0, None, 0b0001);
        self.weigh(&[&t, &s]);
        self.raise(&mut t, 0.9, 1.6, 1.15, 2.6, crown, true, false);
        self.raise(&mut s, 0.9, 1.6, 1.15, 2.6, crown * 0.72, false, false);
        self.vol += 2.0 * (x - 4.3) * 5.0 * zk * 0.8;
        self.link(yj, g, amp, &s, &t, zk - 0.5, ks);
        self.m.bx("Stone", -x + 0.8, yj - 1.5, zk - 0.2, x - 0.8, yj + 2.2, zk + 0.17, "b");
        self.door(&s, 0);
        self.door(&t, 1);
        for (q, i) in [(&s, 1), (&s, 3), (&t, 2), (&t, 3)] { self.skirt(q, i, 0.12) }
        self.street(amp + 0.9);
        self.garden(&t);
        self.garden(&s);
    }
    /// Two towers, one lower, on a planted podium, tied by bridges.
    fn twins(&mut self) {
        let (x, y, big, topf) = (self.x, self.y, self.big, self.n - 1.0);
        let crown = 3.4 * FL * if big { 1.3 } else { 1.0 };
        let p = if big { 4.0 } else { 3.0 } * FL;
        let mut base = self.tower([-x, -y, x, y], vec![0.0, p], 1.0, 0.0, 0, 0.0, Some(6.6), 0b0011);
        let (e, gap, amp) = (1.0, if big { 7.0 } else { 5.0 }, if big { 2.4 } else { 1.7 });
        let (xa, xb) = (-x + e, x - e);
        let wa = (xb - xa - gap) * if big { 0.6 } else { 0.56 };
        let sl = self.d * if big { 0.22 } else { 0.09 };
        let z = self.folds(p, 3.0, topf);
        // the shorter tower stops at the swelling fold nearest to its share of the height
        let aim = topf * if big { 0.62 } else { 0.70 };
        let mut ks = 1;
        for j in (1..z.len()).step_by(2) { if (z[j] / FL - aim).abs() < (z[ks] / FL - aim).abs() { ks = j } }
        let zs = z[..=ks].to_vec();
        let mut t = self.tower([xa, -y + e + sl, xa + wa, y - e], z, amp, 0.6, 0, 0.0, None, 0);
        let mut s = self.tower([xa + wa + gap, -y + e, xb, y - e - sl], zs, amp, 0.3, 0, 0.0, None, 0);
        self.weigh(&[&base, &t, &s]);
        self.raise(&mut base, 1.0, 1.0, 1.0, 1.9, 0.0, true, true);
        self.door(&base, 0);
        self.door(&base, 1);
        self.skirt(&base, 2, 0.12);
        self.skirt(&base, 3, 0.12);
        let k = if big { 1.05 } else { 0.95 };
        self.raise(&mut t, k, k + 0.8, k + 0.3, 2.6, crown, true, false);
        self.raise(&mut s, k, k + 0.8, k + 0.3, 2.6, crown * 0.85, big, false);
        let mid = (t.r[1].max(s.r[1]) + t.r[3].min(s.r[3])) / 2.0;
        for (j, k) in (3..ks).step_by(2).enumerate() {
            let side = if big { [-8.0, 6.0] } else { [-2.2, 2.2] }[j % 2];
            self.bridge(t.r[2] - t.inset(k) - 0.5, s.r[0] + s.inset(k) + 0.5, mid + side, t.z[k], if big { 5.0 } else { 3.6 });
        }
        // podium garden between and in front of the towers
        let (z, inner) = (base.roof, |t: &Tower| [t.r[0] + 5.0, t.r[1] + 5.0, t.r[2] - 5.0, t.r[3] - 5.0]);
        self.paving(base.court, z, 4.4, 0.3, &[inner(&t), inner(&s)]);
        self.park([t.r[2] + 0.2, -y + 3.2, s.r[0] - 0.2, y - 3.2], z, 5.0, 7.5, 2.0, false);
        self.park([xa + 1.6, -y + 3.0, t.r[2] - 1.8, t.r[1] + 0.5], z, 5.0, 7.5, 1.9, big);
        self.park([s.r[0] + 1.8, s.r[3] - 0.5, xb - 1.6, y - 3.0], z, 5.0, 7.5, 1.9, big);
        self.street(1.95);
        self.garden(&t);
        self.garden(&s);
    }
}

impl Tower {
    /// how far this fold steps in because the volume narrows going up
    fn inset(&self, k: usize) -> f64 { self.taper * (self.z[k] - self.z[0]) / (self.z[self.z.len() - 1] - self.z[0]) }
    fn ring(&self, ins: f64, pinch: bool) -> Ring { if pinch { oct(self.r, ins + self.amp, self.bx * 0.5 - self.amp, self.by * 0.5 - self.amp) } else { oct(self.r, ins, 0.12, 0.12) } }
    fn bays(&self, i: usize) -> usize { if i % 2 == 0 { self.nx } else { self.ny } }
    /// The foot left out over an entrance: the middle one when there is one, else none (the two middle legs already make a gable).
    fn gate(&self, i: usize) -> Option<usize> { let n = self.bays(i); if n % 2 == 1 && n > 2 { Some(n / 2) } else { None } }
}
