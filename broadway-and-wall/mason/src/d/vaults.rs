//! VAULTED SHOPS, after Louis Kahn's Kimbell Art Museum (Fort Worth, 1972) and Renzo Piano's Nasher Sculpture Center
//! (Dallas, 2003): one shallow shell per shop, a slot of light along each crown, planting in the channels between, white
//! arches at both ends. The plan is a grid of cells (vault i, side bay j) with a floor count each, so every step, court
//! and terrace falls on a whole vault and a whole bay.
use crate::mesh::*;
use crate::{Board, Info, Lot};
use std::f64::consts::PI;

const FL: f64 = 3.55;
const PV: f64 = 0.12;
/// width of the planted channel between two vaults
const G: f64 = 0.9;
/// width of an arch's rim and leg, and its depth
const LW: f64 = 0.5;
const DR: f64 = 0.65;
/// door head, underside of the canopies, depth of the floor bands
const HD: f64 = 2.5;
const CZ: f64 = 2.66;
const LB: f64 = 0.4;
/// depth of side glass behind its wall
const GD: f64 = 0.44;
/// Chance, seeded by where a piece stands: a piece that one level of detail leaves out never moves another.
struct Dice(u64);
fn mix(v: u64) -> u64 {
    let v = v.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let v = (v ^ (v >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    v ^ (v >> 31)
}
impl Dice {
    fn at(x: f64, y: f64, z: f64) -> Dice { Dice([x, y, z].iter().fold(7, |a, c| mix(a ^ (c * 16.0).round() as i64 as u64))) }
    fn random(&mut self) -> f64 { self.0 = mix(self.0); (self.0 >> 11) as f64 / (1u64 << 53) as f64 }
    fn uniform(&mut self, a: f64, b: f64) -> f64 { a + (b - a) * self.random() }
    fn below(&mut self, n: usize) -> usize { ((self.random() * n as f64) as usize).min(n - 1) }
}
const GOODS: [&str; 5] = ["SignB", "White", "SignA", "Green2", "Wood"];

fn or<T>(c: bool, a: T, b: T) -> T { if c { a } else { b } }
fn rnd(x: f64) -> i32 { round_even(x) as i32 }

/// A wall seen from outside: u along it (x or y), d inwards from its face, z up.
#[derive(Clone, Copy)]
struct Wall { side: char, base: f64 }
fn wall(side: char, base: f64) -> Wall { Wall { side, base } }
impl Wall {
    fn p(self, u: f64, d: f64, z: f64) -> V3 {
        let b = self.base;
        match self.side { 'S' => [u, b + d, z], 'N' => [u, b - d, z], 'E' => [b - d, u, z], _ => [b + d, u, z] }
    }
    fn flip(self) -> bool { matches!(self.side, 'N' | 'W') }
    /// o outer, i inner, s both ends: as the faces of a box
    fn skip(self, k: &str) -> String {
        let (o, i, s) = match self.side { 'S' => ("f", "k", "lr"), 'N' => ("k", "f", "lr"), 'E' => ("r", "l", "fk"), _ => ("l", "r", "fk") };
        k.chars().map(|c| match c { 'o' => o.to_string(), 'i' => i.to_string(), 's' => s.to_string(), c => c.to_string() }).collect()
    }
}
fn arc(xm: f64, hw: f64, r: f64, zs: f64, k: usize) -> Vec<V2> {
    (0..=k).map(|q| { let t = PI * q as f64 / k as f64; [xm - t.cos() * hw, zs + t.sin() * r] }).collect()
}
/// the same over the angles t0 to t1 only
fn part(xm: f64, hw: f64, r: f64, zs: f64, t0: f64, t1: f64, k: usize) -> Vec<V2> {
    (0..=k).map(|q| { let t = t0 + (t1 - t0) * q as f64 / k as f64; [xm - t.cos() * hw, zs + t.sin() * r] }).collect()
}
fn zarc(x: f64, xm: f64, hw: f64, r: f64, zs: f64) -> f64 { zs + r * (1.0 - ((x - xm) / hw).powi(2)).max(0.0).sqrt() }

struct V {
    m: Mesh, r: Dice, info: Info, w: f64, d: f64, nf: i32, sh: u8, gr: u8,
    yf: f64, yb: f64,
    /// vaults, side bays, depth of a bay
    n: i32, mm: i32, p: f64,
    court: Option<i32>, ws: Vec<f64>, x: Vec<V2>,
    /// floors of each cell [vault][bay]
    h: Vec<Vec<i32>>,
    rise: Vec<f64>, zs: Vec<f64>,
    /// of each vault: first built bay, first bay under the shell, first bay with rooms at the ground
    jf: Vec<i32>, jv: Vec<i32>, js: Vec<i32>,
    glassv: Vec<i32>,
    /// the corner windows that run round the corner (left, right), and how far back the shop glass stands
    merge: Vec<[bool; 2]>, fg: Vec<f64>,
}
/// How a shop front is made: canopy, door, corners, goods.
#[derive(Clone, Copy)]
struct Shop { top: Option<f64>, hood: &'static str, door: char, mg: [bool; 2], v: i32 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut s = V::plan(std::mem::take(m), lot);
    s.m.soft = ["Green", "Green2", "Vault", "Rim"].map(String::from).to_vec();
    s.body();
    s.channels();
    s.terraces();
    s.yard();
    s.tell();
    *m = s.m;
    s.info
}

impl V {
    // ------------------------------------------------------------------ plan: widths, floors per cell, springing heights
    fn plan(m: Mesh, lot: Lot) -> V {
        let (w, d, nf, sh, gr) = (lot.w, lot.d, lot.floors.max(1) as i32, lot.shape, lot.ground);
        let (xl, xr, yf, yb) = (-w / 2.0 + 0.7, w / 2.0 - 0.7, -d / 2.0 + 1.45, d / 2.0 - 0.35);
        let mm = rnd((yb - yf) / 3.95).max(2);
        let p = (yb - yf) / mm as f64;
        let mut court = None;
        let wt: Vec<f64> = if sh == 2 {
            let u = (xr - xl) / 5.45;
            // widths of the vaults, 0 the court (one wide)
            let pats: [&[f64]; 7] = [&[1.5, 0.0], &[0.85, 1.6, 0.0], &[0.85, 1.6, 0.0, 1.1], &[1.1, 0.85, 1.6, 0.0, 1.1], &[0.85, 1.6, 0.0, 1.1, 0.85, 1.5], &[1.1, 0.85, 1.6, 0.0, 1.1, 0.85, 1.5], &[1.1, 0.85, 1.6, 0.0, 1.1, 1.6, 0.85, 1.1]];
            let ln = |q: &[f64]| (q.iter().map(|a| or(*a == 0.0, 1.0, *a)).sum::<f64>() - u).abs();
            let mut q = pats[0];
            for a in pats { if ln(a) < ln(q) { q = a } }
            court = q.iter().position(|a| *a == 0.0).map(|a| a as i32);
            q.iter().map(|a| or(*a == 0.0, 1.0, *a)).collect()
        } else { vec![1.0; rnd((xr - xl + G) / 6.1).max(2) as usize] };
        let n = wt.len() as i32;
        let tw = xr - xl - (n - 1) as f64 * G;
        let ws: Vec<f64> = wt.iter().map(|a| a * tw / wt.iter().sum::<f64>()).collect();
        let mut at = xl;
        let x: Vec<V2> = ws.iter().map(|a| { let q = [at, at + a]; at += a + G; q }).collect();
        let mut h = vec![vec![nf; mm as usize]; n as usize];
        if let Some(c) = court { for j in 0..(rnd(mm as f64 * 0.4).min(mm - 1)).max(1) { h[c as usize][j as usize] = 0 } }
        if sh == 3 && nf == 1 {
            // every front one whole bay further back: a diagonal of arches round a square
            let st = if n > 2 { (n - 1).min(or(n < 6, 3, 4)).min((mm - 4).max(1)) } else { 2.min((mm - 3).max(1)) };
            for i in 0..n { for j in 0..(if n > 2 { (i - (n - 1 - st)).max(0) } else { [0, st][i as usize] }) { h[i as usize][j as usize] = 0 } }
        }
        if sh == 3 && nf > 1 {
            for i in 0..n {
                for j in 0..or(mm < 4, 1, 2) { h[i as usize][j] = nf - 1 }
                if nf > 2 && i as f64 >= n as f64 / 2.0 && mm > 5 { for j in 0..4 { h[i as usize][j] = nf - or(j < 2, 2, 1) } }
            }
        }
        let zs0 = nf as f64 * FL + 0.38;
        let zs = ws.iter().enumerate().map(|(i, w)| zs0 + match sh {
            // the wide halls stand a clear step above their neighbours; the narrow ones all spring at one height
            2 if wt[i] >= 1.5 => or(*w > 6.6, 1.7, 1.1),
            // organ pipes: from the corner square each vault is a step taller than the last
            3 if n == 2 => or(i == 0, 1.5, 0.0),
            3 => 1.1 * (or(nf > 1, 2, 3).min(n - 1) - i as i32).max(0) as f64,
            _ => 0.0,
        }).collect();
        let first = |c: &Vec<i32>, f: &dyn Fn(i32) -> bool| c.iter().position(|k| f(*k)).unwrap_or(0) as i32;
        let jf: Vec<i32> = h.iter().map(|c| first(c, &|k| k > 0)).collect();
        let jv = h.iter().map(|c| first(c, &|k| k == nf)).collect();
        let glassv = match (sh, n) { (2, _) => vec![], (1, 2) => vec![0], (_, 2) => vec![1], (_, n) if n < 6 => vec![n / 2], (1, n) => vec![n / 3, n - 2], (_, n) => vec![n / 2, n - 2] };
        let mut s = V { m, r: Dice(7), info: Info::default(), w, d, nf, sh, gr, yf, yb, n, mm, p, court, rise: ws.iter().map(|w| (w * 0.36).max(1.4)).collect(), ws, x, h, zs, jf, jv, js: vec![], glassv, merge: vec![], fg: vec![] };
        s.js = (0..n).map(|i| { let j = s.jf[i as usize]; j + s.opn(i, j) as i32 }).collect();
        for i in 0..n {
            let j = s.js[i as usize];
            s.fg.push(s.y(j) + or(s.opn(i, s.jf[i as usize]), 0.3, 0.42));
            let q = [(-1, i - 1), (1, i + 1)].map(|(sd, o)| s.ws[i as usize] - 2.0 * LW > 2.3 && !s.solid(o, j, 0) && s.skind(i, j, sd, !(0..n).contains(&o)) == "shop");
            s.merge.push(q);
        }
        s
    }
    /// The accent colour on the corner shop, plain linen on the next, in turn.
    fn sign(&self, i: i32) -> &'static str { or((self.n - 1 - i) % 2 == 0, "SignA", "SignB") }
    /// A great rib at every second pier, on the same lines over all vaults; short ones keep each.
    fn rib(&self, j: i32) -> bool { self.mm < 4 || (self.mm - j) % 2 == 0 }
    fn y(&self, j: i32) -> f64 { self.yf + j as f64 * self.p }
    fn zt(&self, k: i32) -> f64 { or(k > 0, k as f64 * FL + 0.2, PV) }
    fn hh(&self, i: i32, j: i32) -> i32 { self.h[i as usize][j as usize] }
    /// an open bay at the ground: the market's hall, the arcade
    fn opn(&self, i: i32, j: i32) -> bool { self.gr > 1 && j == self.jf[i as usize] && self.mm - self.jf[i as usize] > 1 }
    fn solid(&self, i: i32, j: i32, k: i32) -> bool { (0..self.n).contains(&i) && (0..self.mm).contains(&j) && k < self.hh(i, j) && !(k == 0 && self.opn(i, j)) }
    fn skind(&self, i: i32, j: i32, s: i32, free: bool) -> &'static str {
        if !free { return "shop" }
        let js = self.js[i as usize];
        let (l, e, t) = (self.mm - js, j - js, self.mm - 1 - j);
        if s > 0 {
            if e < or(l >= 5, 2, 1) { return "shop" }
            if l >= 4 { return if t == 0 || (l >= 9 && e == 2 + (l - 4) / 2) { "trellis" } else if t == 1 { "door" } else { "win" } }
            return or(t == 0, "door", "win");
        }
        if l >= 4 { return if t == 0 || (l >= 9 && e == (l - 2) / 2) { "trellis" } else if t == 1 { "door" } else { "win" } }
        or(t == 0 && l > 1, "trellis", "win")
    }

    // ------------------------------------------------------------------ small parts
    #[allow(clippy::too_many_arguments)]
    fn b(&mut self, mat: &str, x0: f64, y0: f64, z0: f64, x1: f64, y1: f64, z1: f64, skip: &str) { self.m.bx(mat, x0.min(x1), y0.min(y1), z0, x0.max(x1), y0.max(y1), z1, skip) }
    /// How many flats an arch has: from afar a low building, all roof, makes do with four.
    fn segs(&self) -> usize { self.m.pick(24, 8, or(self.nf > 1, 6, 4)) }
    fn strip(&mut self, mat: &str, p: &[V2], ya: f64, yb: f64, flip: bool) {
        for w in p.windows(2) {
            let mut q = [[w[0][0], ya, w[0][1]], [w[1][0], ya, w[1][1]], [w[1][0], yb, w[1][1]], [w[0][0], yb, w[0][1]]];
            if flip { q.reverse() }
            let uv = q.map(|c| [c[0], c[1]]);
            self.m.poly_uv(mat, &q, &uv, [0.0; 2]);
        }
    }
    /// The band between an inner and an outer curve, facing s.
    fn face(&mut self, mat: &str, i: &[V2], o: &[V2], y: f64, s: i32) {
        for k in 0..i.len() - 1 {
            let mut q = [i[k], i[k + 1], o[k + 1], o[k]].map(|c| [c[0], y, c[1]]);
            if s > 0 { q.reverse() }
            self.m.poly(mat, &q);
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn blob(&mut self, x: f64, y: f64, z: f64, r: f64, hh: f64, mat: &str, n: usize, sy: f64) {
        let t = self.r.random() * 6.0;
        if !self.m.near() { return self.tuft(x, y, z, r, hh, mat, 5, sy, t) }
        let mut a = vec![];
        for (f, q) in [(0.72, 0.0), (1.0, 0.42), (0.62, 0.85)] { a.push(self.ring(x, y, z + hh * q, r * f, sy, t, n, 0.88, 0.24)) }
        for w in a.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, w[0][i], w[0][j], w[1][j], w[1][i]) } }
        for i in 0..n { self.m.poly(mat, &[a[2][i], a[2][(i + 1) % n], [x, y, z + hh]]) }
    }
    /// The same seen from afar: a plain clump. The far level keeps only the crowns of trees.
    #[allow(clippy::too_many_arguments)]
    fn tuft(&mut self, x: f64, y: f64, z: f64, r: f64, hh: f64, mat: &str, n: usize, sy: f64, t: f64) {
        if self.m.l == 2 && r < 0.9 { return }
        let ring = |z: f64, f: f64| -> Vec<V3> { (0..n).map(|i| { let e = t + 2.0 * PI * i as f64 / n as f64; [x + e.cos() * r * f, y + e.sin() * r * f * sy, z] }).collect() };
        let (a, b) = (ring(z, 0.75), ring(z + hh * 0.5, 1.02));
        for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, a[i], a[j], b[j], b[i]); self.m.poly(mat, &[b[i], b[j], [x, y, z + hh * 1.04]]) }
    }
    /// A row of plants seen from afar: a ridge of leaves.
    #[allow(clippy::too_many_arguments)]
    fn hedge(&mut self, mat: &str, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, h: f64) {
        let (a, b, c, d) = ([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
        if x1 - x0 > y1 - y0 {
            let e = (y1 - y0) / 2.0;
            let (p, q) = ([x0 + e, y0 + e, z + h], [x1 - e, y0 + e, z + h]);
            self.m.quad(mat, a, b, q, p); self.m.quad(mat, c, d, p, q); self.m.poly(mat, &[b, c, q]); self.m.poly(mat, &[d, a, p]);
        } else {
            let e = (x1 - x0) / 2.0;
            let (p, q) = ([x0 + e, y0 + e, z + h], [x0 + e, y1 - e, z + h]);
            self.m.quad(mat, b, c, q, p); self.m.quad(mat, d, a, p, q); self.m.poly(mat, &[a, b, p]); self.m.poly(mat, &[c, d, q]);
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn ring(&mut self, x: f64, y: f64, z: f64, r: f64, sy: f64, t: f64, n: usize, a: f64, b: f64) -> Vec<V3> {
        (0..n).map(|i| {
            let e = t + 2.0 * PI * i as f64 / n as f64;
            let px = x + e.cos() * r * (a + b * self.r.random());
            [px, y + e.sin() * r * sy * (a + b * self.r.random()), z]
        }).collect()
    }
    #[allow(clippy::too_many_arguments)]
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, hh: f64, mat: &str, sy: f64, n: usize, cap: bool) {
        let t = self.r.random() * 6.0;
        if !self.m.near() { return self.tuft(x, y, z, r, hh, mat, 4, sy, t) }
        let a = self.ring(x, y, z + hh * 0.05, r, sy, t, n, 0.9, 0.2);
        let b = self.ring(x, y, z + hh * 0.72, r * 0.72, sy, t, n, 0.9, 0.2);
        for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, a[i], a[j], b[j], b[i]); self.m.poly(mat, &[b[i], b[j], [x, y, z + hh]]) }
        if cap { let q: Vec<V3> = a.into_iter().rev().collect(); self.m.poly(mat, &q) }
    }
    fn leaf(&mut self) -> &'static str { or(self.r.random() < 0.6, "Green", "Green2") }
    fn tree(&mut self, x: f64, y: f64, z: f64, hh: f64, r: f64) {
        self.r = Dice::at(x, y, z);
        if self.m.l == 2 { return self.tuft(x, y, z + hh * 0.36, r * 1.06, hh * 0.62, "Green", 6, 1.0, 0.0) }
        let q: Vec<V2> = [0.0f64, 1.57, 3.14, 4.71].iter().map(|a| [x + a.cos() * 0.1, y + a.sin() * 0.1]).collect();
        self.m.prism("Wood", &q, z, z + hh * 0.5, None, None);
        let t = self.r.random() * 6.0;
        self.blob(x, y, z + hh * 0.44, r * 0.8, hh * 0.56, "Green", 7, 1.0);
        for e in 0..3 {
            let (e, a) = (e as f64, t + e as f64 * 2.1);
            self.blob(x + a.cos() * r * 0.45, y + a.sin() * r * 0.45, z + hh * (0.34 + 0.05 * e), r * (0.66 - 0.05 * e), hh * 0.42, "Green", 6, 1.0)
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn planter(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, hh: f64, plants: bool) {
        if self.m.l == 2 || (self.m.l == 1 && !plants) {
            // a box of leaves, as high as its plants
            let (sh, top) = ((x1 - x0).min(y1 - y0), z + hh);
            if self.m.l == 1 { self.b("White", x0, y0, z, x1, y1, top, "b") }
            if self.m.l == 2 { let t = top + or(plants, sh * 0.4, 0.0); self.m.quad("Leaf", [x0, y0, t], [x1, y0, t], [x1, y1, t], [x0, y1, t]) }
            else { self.m.quad("Green", [x0 + 0.12, y0 + 0.12, top + 0.02], [x1 - 0.12, y0 + 0.12, top + 0.02], [x1 - 0.12, y1 - 0.12, top + 0.02], [x0 + 0.12, y1 - 0.12, top + 0.02]) }
            return;
        }
        let e = 0.12;
        if self.m.l == 1 { self.b("White", x0, y0, z, x1, y1, z + hh, "b"); self.m.quad("Green", [x0 + e, y0 + e, z + hh + 0.02], [x1 - e, y0 + e, z + hh + 0.02], [x1 - e, y1 - e, z + hh + 0.02], [x0 + e, y1 - e, z + hh + 0.02]) }
        else {
        let (p, q) = (rect(x0, y0, x1, y1), rect(x0 + e, y0 + e, x1 - e, y1 - e));
        self.m.prism("White", &p, z, z + hh, None, None);
        for k in 0..4 { let j = (k + 1) % 4; self.m.quad("White", at(p[k], z + hh), at(p[j], z + hh), at(q[j], z + hh), at(q[k], z + hh)) }
        let lid: Vec<V3> = q.iter().map(|c| at(*c, z + hh)).collect();
        self.m.poly("Green", &lid);
        }
        if !plants { return }
        let (l, s) = (x1 - x0, y1 - y0);
        let (al, ln, sh) = (l >= s, l.max(s), l.min(s));
        let c = rnd(ln / (sh * 1.25 + 0.25)).max(1);
        for i in 0..c {
            let f = (i as f64 + 0.5) / c as f64;
            self.r = Dice::at(x0 + f, y0, z + f * 3.0);
            let r = (ln / c as f64).min(sh * 1.2) * 0.56;
            let t = r * self.r.uniform(1.0, 1.7);
            let g = self.leaf();
            self.bush(or(al, x0 + l * f, (x0 + x1) / 2.0), or(al, (y0 + y1) / 2.0, y0 + s * f), z + hh - 0.03, r, t, g, 1.0, 6, true)
        }
    }
    fn table(&mut self, x: f64, y: f64, z: f64, um: &str) {
        let hex = |r: f64| -> Vec<V2> { (0..6).map(|a| { let t = a as f64 * PI / 3.0; [x + t.cos() * r, y + t.sin() * r] }).collect() };
        if self.m.mid() { self.m.prism("White", &hex(0.42), z + 0.7, z + 0.76, Some("White"), self.m.near().then_some("White")) }
        if self.m.l == 2 && um.is_empty() { return }
        self.b("Frame", x - 0.05, y - 0.05, z, x + 0.05, y + 0.05, z + or(um.is_empty(), 0.7, 2.3), "bt");
        for s in [-1.0, 1.0] {
            self.b("Wood", x + s * 0.85 - 0.22, y - 0.22, z + 0.38, x + s * 0.85 + 0.22, y + 0.22, z + 0.47, "");
            self.b("Wood", x + s * 1.03 - 0.04, y - 0.22, z + 0.47, x + s * 1.03 + 0.04, y + 0.22, z + 0.85, "b");
            self.b("Frame", x + s * 0.85 - 0.15, y - 0.15, z, x + s * 0.85 + 0.15, y + 0.15, z + 0.38, "bt");
        }
        if um.is_empty() { return }
        let q: Vec<V3> = hex(1.35).iter().map(|c| at(*c, z + 2.15)).collect();
        for a in 0..6 { self.m.poly(um, &[q[a], q[(a + 1) % 6], [x, y, z + 2.75]]) }
        if self.m.near() { let q: Vec<V3> = q.into_iter().rev().collect(); self.m.poly(um, &q) }
    }
    fn bench(&mut self, x: f64, y: f64, z: f64, l: f64) {
        self.b("Wood", x - l / 2.0, y - 0.24, z + 0.38, x + l / 2.0, y + 0.24, z + 0.47, "");
        for s in [-1.0, 1.0] { let c = x + s * l * 0.33; self.b("Stone", c - 0.17, y - 0.17, z, c + 0.17, y + 0.17, z + 0.38, "bt") }
    }
    /// A wall lantern facing south.
    fn lamp(&mut self, x: f64, y: f64, z: f64) {
        self.b("Frame", x - 0.14, y - 0.03, z - 0.2, x + 0.14, y, z + 0.4, "bk");
        self.b("Lit", x - 0.1, y - 0.22, z - 0.12, x + 0.1, y - 0.03, z + 0.28, "k");
        self.b("Frame", x - 0.14, y - 0.26, z + 0.28, x + 0.14, y - 0.03, z + 0.35, "k");
    }
    fn pend(&mut self, x: f64, y: f64, z: f64, zt: f64) {
        self.b("Frame", x - 0.02, y - 0.02, z + 0.3, x + 0.02, y + 0.02, zt, "bt");
        self.b("Lit", x - 0.17, y - 0.17, z, x + 0.17, y + 0.17, z + 0.3, "");
    }
    fn rod(&mut self, p: V3, q: V3, t: f64) {
        let v = sub(q, p);
        let az = norm(v);
        let ax = norm(cross([0.0, 0.0, 1.0], az));
        self.m.obox("Frame", p, ax, cross(az, ax), az, t, t, dot(v, v).sqrt(), "bt");
    }
    // on a wall
    #[allow(clippy::too_many_arguments)]
    fn wb(&mut self, w: Wall, mat: &str, u0: f64, u1: f64, d0: f64, d1: f64, z0: f64, z1: f64, skip: &str) {
        let (p, q) = (w.p(u0, d0, z0), w.p(u1, d1, z1));
        self.b(mat, p[0], p[1], z0, q[0], q[1], z1, &w.skip(skip))
    }
    /// Points (u, d, z) counter-clockwise for somebody in front of the wall; `back`: seen from behind it.
    fn wq(&mut self, w: Wall, mat: &str, pts: &[V3], back: bool) {
        let mut r: Vec<V3> = pts.iter().map(|c| w.p(c[0], c[1], c[2])).collect();
        let mut uv: Vec<V2> = pts.iter().map(|c| [c[0], c[2]]).collect();
        if w.flip() != back { r.reverse(); uv.reverse() }
        self.m.poly_uv(mat, &r, &uv, [20.0, 12.0]);
    }
    #[allow(clippy::too_many_arguments)]
    fn pane(&mut self, w: Wall, mat: &str, u0: f64, u1: f64, d: f64, z0: f64, z1: f64) { self.wq(w, mat, &[[u0, d, z0], [u1, d, z0], [u1, d, z1], [u0, d, z1]], false) }
    /// A ribbed panel: a folded face, 0.15 deep in front of depth d.
    fn flute(&mut self, w: Wall, u0: f64, u1: f64, d: f64, z0: f64, z1: f64) {
        if !self.m.near() { return self.pane(w, "Wood", u0, u1, d - 0.08, z0, z1) }
        let c = rnd((u1 - u0) / or(self.nf < 3, 0.45, 0.7)).max(2);
        let e = (u1 - u0) / c as f64;
        for k in 0..c {
            let (a, o) = (u0 + k as f64 * e, d - 0.15);
            self.wq(w, "Wood", &[[a, d, z0], [a + e / 2.0, o, z0], [a + e / 2.0, o, z1], [a, d, z1]], false);
            self.wq(w, "Wood", &[[a + e / 2.0, o, z0], [a + e, d, z0], [a + e, d, z1], [a + e / 2.0, o, z1]], false);
        }
    }
    fn rail(&mut self, w: Wall, u0: f64, u1: f64, d: f64, z: f64, hh: f64) {
        self.wb(w, "Frame", u0, u1, d - 0.03, d + 0.04, z + hh - 0.06, z + hh, "s");
        self.wb(w, "Frame", u0, u1, d - 0.02, d + 0.02, z + 0.1, z + 0.15, "sibt");
        let c = rnd((u1 - u0) / 0.7).max(2);
        for k in 1..c { let a = u0 + (u1 - u0) * k as f64 / c as f64; self.wb(w, "Frame", a - 0.02, a + 0.02, d - 0.02, d + 0.02, z + 0.15, z + hh - 0.06, "tbi") }
    }
    /// A blank sign board for the tenant's name, in a thin frame: the game is told where.
    #[allow(clippy::too_many_arguments)]
    fn board(&mut self, w: Wall, u: f64, hw: f64, d: f64, z0: f64, z1: f64, mat: &str) {
        self.wb(w, "Frame", u - hw - 0.05, u + hw + 0.05, d, d + 0.06, z0, z1 + 0.05, "");
        self.wb(w, mat, u - hw, u + hw, d - 0.04, d + 0.04, z0 + 0.03, z1, "ib");
        let (p, f) = (w.p(u, d - 0.04, (z0 + 0.03 + z1) / 2.0), match w.side { 'S' => -PI / 2.0, 'N' => PI / 2.0, 'E' => 0.0, _ => PI });
        if hw >= 0.8 && z1 - z0 - 0.03 >= 0.35 { self.info.boards.push(Board { x: p[0], y: p[1], z: p[2], face: f, w: 2.0 * hw, h: z1 - z0 - 0.03 }) }
    }
    /// A lit window 0.85 m deep. mg: that end runs on round the corner; b0, b1: the ends of its back wall.
    #[allow(clippy::too_many_arguments)]
    fn display(&mut self, w: Wall, u0: f64, u1: f64, d: f64, v: i32, mg: [bool; 2], b0: f64, b1: f64) {
        let (z0, z1, dp) = (PV + 0.4, HD, d + 0.85);
        if !self.m.near() { // its goods and its light as one tone
            self.pane(w, "Show", u0, u1, d, or(self.m.l == 1, z0, PV), z1);
            if self.m.l == 1 { self.wb(w, "Stone", u0, u1, d - 0.14, d, PV, z0, "ibs") }
            return;
        }
        self.r = Dice::at(u0, d, w.base);
        self.wq(w, "Wood", &[[u0, d, z0], [u1, d, z0], [u1, dp, z0], [u0, dp, z0]], false);
        self.wq(w, "Lit", &[[u0, dp, z1], [u1, dp, z1], [u1, d, z1], [u0, d, z1]], false);
        self.pane(w, "Lit", b0, b1, dp, z0, z1);
        let (ul, ur) = (u0 + 0.02, u1 - 0.02);
        let open = mg[0] || mg[1];
        let xx = |k: &'static str| or(open, "", k);
        if !mg[0] { self.wq(w, "Lit", &[[ul, d, z0], [ul, dp, z0], [ul, dp, z1], [ul, d, z1]], false) }
        if !mg[1] { self.wq(w, "Lit", &[[ur, dp, z0], [ur, d, z0], [ur, d, z1], [ur, dp, z1]], false) }
        self.wb(w, "Stone", u0, u1, d - 0.12, d + 0.06, PV, z0 - 0.04, "ibs");
        self.wb(w, "White", u0, u1, d - 0.16, d + 0.06, z0 - 0.04, z0 + 0.03, "bs");
        let c = rnd((u1 - u0) / 1.25).max(1);
        for q in 0..=c { let a = (u0 + (u1 - u0) * q as f64 / c as f64).max(u0 + 0.04).min(u1 - 0.04); self.wb(w, "Frame", a - 0.04, a + 0.04, d - 0.05, d + 0.04, z0 + 0.03, z1, "tb") }
        let l = b1 - b0;
        if l < 0.45 { return }
        match v {
            0 => { // clothes: figures on stands and a rail behind
                let c = ((l / 0.85) as i32).max(1);
                self.wb(w, "Frame", b0 + 0.1, b1 - 0.1, dp - 0.2, dp - 0.16, 2.02, 2.06, xx("ibs"));
                for q in 0..c {
                    let a = b0 + l * (q as f64 + 0.5) / c as f64;
                    let g = GOODS[(q * 2 + (u0 * 3.0) as i32).rem_euclid(3) as usize];
                    self.wb(w, "Frame", a - 0.03, a + 0.03, d + 0.3, d + 0.36, z0, z0 + 0.55, xx("tbi"));
                    self.wb(w, g, a - 0.2, a + 0.2, d + 0.22, d + 0.44, z0 + 0.55, z0 + 1.25, xx("i"));
                    self.wb(w, "Wood", a - 0.08, a + 0.08, d + 0.25, d + 0.41, z0 + 1.3, z0 + 1.55, xx("i"));
                    for e in [-0.28, 0.0, 0.3] { self.wb(w, GOODS[(a * 7.0 + e * 10.0).abs() as usize % 5], a + e - 0.09, a + e + 0.09, dp - 0.3, dp - 0.08, 1.25, 2.02, xx("itb")) }
                }
            }
            1 => { // shelves of boxes, books and pots
                for zz in [1.05, 1.62] {
                    self.wb(w, "Wood", b0 + 0.04, b1 - 0.04, dp - 0.36, dp, zz, zz + 0.05, xx("is"));
                    let c = ((l / 0.42) as i32).max(2);
                    for q in 0..c {
                        let a = b0 + l * (q as f64 + 0.5) / c as f64;
                        let e = 0.1 + 0.06 * self.r.random();
                        let g = GOODS[self.r.below(5)];
                        let t = 0.24 * self.r.random();
                        self.wb(w, g, a - e, a + e, dp - 0.3, dp - 0.08, zz + 0.05, zz + 0.2 + t, xx("ib"));
                    }
                }
                self.wb(w, "Wood", b0 + 0.15, b1 - 0.15, d + 0.2, d + 0.48, z0, z0 + 0.3, xx("ib"));
                for q in 0..3 { let a = b0 + l * (q as f64 + 0.5) / 3.0; self.wb(w, GOODS[q], a - 0.14, a + 0.14, d + 0.24, d + 0.44, z0 + 0.3, z0 + 0.5 + 0.1 * q as f64, xx("ib")) }
            }
            _ => { // flowers and fruit on steps
                for (q, zz) in [(0.0, 0.75), (1.0, 1.15)] { self.wb(w, "Wood", b0 + 0.05, b1 - 0.05, d + 0.2 + 0.33 * q, d + 0.53 + 0.33 * q, z0, zz, xx("is")) }
                let c = ((l / 0.5) as i32).max(2);
                for q in 0..c {
                    let a = b0 + l * (q as f64 + 0.5) / c as f64;
                    self.wb(w, GOODS[(q as usize + 1) % 4], a - 0.18, a + 0.18, d + 0.25, d + 0.5, 0.75, 0.95, xx("ib"));
                    let p = w.p(a, d + 0.68, 1.13);
                    let t = 0.42 + 0.25 * self.r.random();
                    let g = self.leaf();
                    self.blob(p[0], p[1], p[2], 0.2, t, g, 4, 1.0);
                }
                for e in [0.25, 0.75] { self.wb(w, "Lit", b0 + l * e - 0.09, b0 + l * e + 0.09, d + 0.35, d + 0.53, 2.05, 2.25, xx("i")) }
            }
        }
    }
    /// A slab between two piers, hung on two rods from the pier faces (at depth `face`).
    #[allow(clippy::too_many_arguments)]
    fn canopy(&mut self, w: Wall, u0: f64, u1: f64, d0: f64, d1: f64, mat: &str, face: f64) {
        self.wb(w, mat, u0 + 0.03, u1 - 0.03, d1, d0, CZ, CZ + 0.15, "i");
        for (a, b) in [(u0 + 0.1, u0 - 0.14), (u1 - 0.1, u1 + 0.14)] { self.rod(w.p(a, d1 + 0.1, CZ + 0.14), w.p(b, face + 0.01, CZ + 1.15), 0.05) }
    }
    fn awning(&mut self, w: Wall, u0: f64, u1: f64, d0: f64, d1: f64, mat: &str) {
        let (a, b, z1, z2) = (u0 + 0.04, u1 - 0.04, CZ + 0.22, CZ - 0.12);
        let q = [[a, d1, z2], [b, d1, z2], [b, d0, z1], [a, d0, z1]];
        self.wq(w, mat, &q, false);
        if self.m.l == 2 { return }
        self.wb(w, mat, a, b, d1 - 0.03, d1 + 0.02, z2 - 0.24, z2, "");
        if self.m.l == 1 { return }
        self.wq(w, mat, &q.map(|c| [c[0], c[1], c[2] - 0.06]), true);
        self.wb(w, mat, a, b, d1 - 0.05, d1 - 0.03, z2 - 0.03, z2 + 0.02, "");
        for (u, s) in [(a, 1.0), (b, -1.0)] {
            for e in [0.0, 0.03] { let c = u + s * e; self.wq(w, mat, &[[c, d1, z2 - 0.05], [c, d0, z2 - 0.05], [c, d0, z1], [c, d1, z2]], (s > 0.0) != (e > 0.0)) }
            self.rod(w.p(u + s * 0.06, 0.02, z2 - 0.75), w.p(u + s * 0.06, d1 + 0.06, z2 - 0.1), 0.045);
        }
    }

    // ------------------------------------------------------------------ the end of a vault: white portal, arch, infill
    /// A portal frame with an arched head. top: a flat topped wall (a terrace above); one floor under a terrace gets a
    /// straight head.
    #[allow(clippy::too_many_arguments)]
    fn portal(&mut self, i: i32, y: f64, s: i32, z0: f64, mut zs: f64, r: f64, top: Option<f64>, wide: f64) {
        let [a, b] = self.x[i as usize];
        let (xm, hw) = ((a + b) / 2.0, (b - a) / 2.0);
        let (ya, yb) = or(s < 0, (y, y + DR), (y - DR, y));
        if let Some(t) = top.filter(|t| t - z0 < 4.2) {
            zs = t - LB;
            self.b("White", a, ya, zs, b, yb, t, "");
        } else {
            let k = self.segs();
            let (o, n) = (arc(xm, hw, r, zs, k), arc(xm, hw - LW, r - LW, zs, k));
            self.face("White", &n, &o, ya, -1);
            self.face("White", &n, &o, yb, 1);
            self.strip("Rim", &n, ya, yb, true);
            if let Some(tp) = top {
                let t: Vec<V2> = o.iter().map(|q| [q[0], tp]).collect();
                self.face("Stone", &o, &t, y, s);
                if self.m.near() { self.face("Stone", &o, &t, or(s < 0, yb, ya), -s) }
                self.m.quad("Stone", [b, ya, zs], [b, yb, zs], [b, yb, tp], [b, ya, tp]);
                self.m.quad("Stone", [a, yb, zs], [a, ya, zs], [a, ya, tp], [a, yb, tp]);
            } else { self.strip("Rim", &o, ya, yb, false) }
        }
        for (q0, q1) in [(a, a + wide), (b - wide, b)] {
            self.b("White", q0, ya, z0, q1, yb, zs, or(self.m.l == 2, "b", "bt"));
            if self.m.l == 2 { continue }
            self.b("Stone", q0 - 0.05, ya - 0.05, z0, q1 + 0.05, yb + 0.05, z0 + 0.32, or(self.m.near(), "b", "bt"));
            if wide > LW { self.b("White", q0 - 0.05, ya - 0.05, zs - 0.2, q1 + 0.05, yb + 0.05, zs - 0.02, "") }
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn archpane(&mut self, w: Wall, mat: &str, xa: f64, xb: f64, d: f64, za: f64, zs: f64, ri: f64) {
        let mut q = vec![[xa, d, za], [xb, d, za]];
        let k = self.segs();
        q.extend(arc((xa + xb) / 2.0, (xb - xa) / 2.0, ri, zs, k).iter().rev().map(|p| [p[0], d, p[1]]));
        self.wq(w, mat, &q, false);
    }
    /// Mullions up to the arch (zs, ri), or to a straight head.
    #[allow(clippy::too_many_arguments)]
    fn bars(&mut self, w: Wall, xa: f64, xb: f64, d: f64, za: f64, head: Result<f64, (f64, f64)>, c: i32) {
        let c = or(c > 0, c, rnd((xb - xa) / 1.05).max(2));
        for q in 1..c {
            let x = xa + (xb - xa) * q as f64 / c as f64;
            let z = match head { Ok(z) => z, Err((zs, ri)) => zarc(x, (xa + xb) / 2.0, (xb - xa) / 2.0, ri, zs) - 0.01 };
            self.wb(w, "Frame", x - 0.045, x + 0.045, d - 0.1, d + 0.02, za, z, "tbi");
        }
    }
    /// A floor edge: ribbed timber between two pale lines.
    fn band(&mut self, w: Wall, u0: f64, u1: f64, z: f64) {
        let d = 0.3;
        if self.m.l == 2 {
            let t = z + 0.08;
            self.wq(w, "White", &[[u0, d - 0.08, t], [u1, d - 0.08, t], [u1, d + 0.02, t], [u0, d + 0.02, t]], false);
            return self.pane(w, "Band", u0, u1, d - 0.08, z - LB - 0.07, t);
        }
        self.wb(w, "White", u0, u1, d - 0.2, d + 0.3, z - LB - 0.07, z - LB, "is");
        self.flute(w, u0, u1, d, z - LB, z);
        self.wb(w, "White", u0, u1, d - 0.2, d + 0.3, z, z + 0.08, or(self.m.near(), "is", "isb"));
    }
    /// The glass wall of one shop under its arch: door to one side, lit windows, transom, sign.
    fn shopfront(&mut self, i: i32, y: f64, d: f64, zs: f64, ri: f64, k: Shop) {
        let [a, b] = self.x[i as usize];
        let (xa, xb, w, mg, v) = (a + LW, b - LW, wall('S', y), k.mg, k.v);
        let (l, xm, mt) = (xb - xa, (xa + xb) / 2.0, self.sign(i));
        let dw = or(l > 3.9, 1.9, 1.15);
        let door = if k.door == 'C' && l - dw < 1.6 { 'R' } else { k.door };
        let d0 = match door { 'L' => xa, 'C' => xm - dw / 2.0, _ => xb - dw };
        let d1 = d0 + dw;
        self.info.doors.push([(d0 + d1) / 2.0, y + d]);
        if d0 - xa > 0.3 { self.display(w, or(mg[0], a + 0.38, xa), d0, d, v, [mg[0], false], or(mg[0], a + 1.21, xa), d0) }
        if xb - d1 > 0.3 { self.display(w, d1, or(mg[1], b - 0.38, xb), d, v, [false, mg[1]], d1, or(mg[1], b - 1.21, xb)) }
        self.wb(w, "Frame", xa, xb, d - 0.12, d + 0.03, HD, HD + 0.12, "is");
        let zt = or(self.m.near(), HD + 0.12, HD);
        if let Some(t) = k.top { self.pane(w, "Shop", xa, xb, d, zt, t); self.bars(w, xa, xb, d, zt, Ok(t), 0) }
        else {
            self.archpane(w, "Shop", xa, xb, d, zt, zs, ri);
            self.bars(w, xa, xb, d, zt, Err((zs, ri)), 0);
            self.wb(w, "Frame", xa, xb, d - 0.14, d + 0.02, zs - 0.06, zs + 0.06, "is");
        }
        // the doors: timber leaves with a lit pane
        let near = self.m.near();
        if !near { self.pane(w, or(self.m.l == 1, "Wood", "Show"), d0, d1, d, PV, HD) }
        if near { self.pane(w, "Lit", d0, d1, d + 0.12, PV, HD) }
        let n = or(dw > 1.5, 2, 1);
        let e = dw / n as f64;
        self.wb(w, "Wood", d0, d0 + 0.07, d - 0.14, d + 0.12, PV, HD, "bti");
        self.wb(w, "Wood", d1 - 0.07, d1, d - 0.14, d + 0.12, PV, HD, "bti");
        for q in 0..or(near, n, 0) {
            let q0 = d0 + or(q == 0, 0.07, 0.0) + e * q as f64 + 0.01;
            let q1 = d0 + e * (q + 1) as f64 - or(q == n - 1, 0.07, 0.0) - 0.01;
            for (e0, e1, f0, f1) in [(q0, q0 + 0.12, 0.0, HD - PV), (q1 - 0.12, q1, 0.0, HD - PV), (q0 + 0.12, q1 - 0.12, 0.0, 0.55), (q0 + 0.12, q1 - 0.12, 1.2, 1.28), (q0 + 0.12, q1 - 0.12, HD - PV - 0.16, HD - PV)] {
                self.wb(w, "Wood", e0, e1, d - 0.03, d + 0.06, PV + f0 + 0.01, PV + f1, or(e1 - e0 > 0.2, "ibs", "ibt"))
            }
            let hx = or(q == 0 && n == 2, q1 - 0.2, q0 + 0.2);
            self.wb(w, "White", hx - 0.025, hx + 0.025, d - 0.1, d - 0.03, PV + 0.8, PV + 1.6, "b");
        }
        let hw = (l * 0.38).min(1.9);
        match k.hood {
            "slab" => { self.canopy(w, xa, xb, d - 0.12, -1.0, mt, 0.0); self.board(w, xm, hw, -0.9, CZ + 0.15, CZ + 0.61, mt) }
            "awning" => { self.awning(w, xa, xb, d - 0.12, -1.05, mt); self.board(w, xm, hw, d - 0.16, CZ + 0.21, CZ + or(k.top.is_none(), 0.7, 0.6), mt) }
            _ => {}
        }
    }
    /// The floors above the shop, each one different: loggias behind a rail, then the tall arched window set back.
    #[allow(clippy::too_many_arguments)]
    fn upper(&mut self, i: i32, y: f64, k0: i32, k1: i32, zs: f64, ri: f64, side: char, trough: bool) {
        let [a, b] = self.x[i as usize];
        let (xa, xb, w) = (a + LW, b - LW, wall(side, y));
        let l = xb - xa;
        for k in k0.max(1)..k1 {
            let z = self.zt(k);
            let lz = or(k > k0, z + 0.08, z);
            if k > k0 { self.band(w, xa, xb, z) }
            if k == k1 - 1 {
                let d = if self.m.l == 2 { 0.3 } else { or(side == 'S', 0.6, 0.4) };
                self.archpane(w, "Glass", xa, xb, d, lz, zs, ri);
                self.bars(w, xa, xb, d, lz, Err((zs, ri)), 0);
                self.wb(w, "Frame", xa, xb, d - 0.14, d + 0.02, zs - 0.06, zs + 0.06, "is");
                let zd = (zs - 0.6).min(lz + 2.4);
                self.wb(w, "Frame", xa, xb, d - 0.12, d + 0.02, zd - 0.04, zd + 0.04, "is");
                if side == 'S' && trough {
                    self.wb(w, "White", xa, xb, 0.06, 0.42, lz, lz + 0.4, "sb");
                    if self.m.l == 1 { let (p, q) = (w.p(xa, 0.02, 0.0), w.p(xb, 0.5, 0.0)); self.hedge("Leaf", p[0], p[1], q[0], q[1], lz + 0.4, 0.42) }
                    if self.m.l == 2 { self.pane(w, "Leaf", xa, xb, 0.1, lz, lz + 0.72) }
                    let c = rnd(l / 0.75).max(3);
                    for q in 0..or(self.m.near(), c, 0) { self.r = Dice::at(xa + q as f64, y, lz); let p = w.p(xa + l * (q as f64 + 0.5) / c as f64, 0.22, 0.0); let t = self.r.uniform(0.35, 0.6); let g = self.leaf(); self.bush(p[0], p[1], lz + 0.36, 0.36, t, g, 1.0, 5, true) }
                }
            } else if side == 'N' {
                let t = self.zt(k + 1) - LB;
                self.pane(w, "Glass", xa, xb, or(self.m.l == 2, 0.3, 0.4), lz, t);
                self.bars(w, xa, xb, 0.4, lz, Ok(t), 0);
            } else {
                let (d, zc) = (1.55, self.zt(k + 1) - LB);
                self.wq(w, "Paving", &[[xa, 0.1, lz + 0.03], [xb, 0.1, lz + 0.03], [xb, d, lz + 0.03], [xa, d, lz + 0.03]], false);
                self.wb(w, "Paving", xa, xb, 0.08, 0.12, lz, lz + 0.03, "sib");
                if self.m.mid() { self.wq(w, "Wood", &[[xa, d, zc], [xb, d, zc], [xb, 0.3, zc], [xa, 0.3, zc]], false) }
                self.pane(w, "Glass", xa, xb, d, lz, zc);
                self.bars(w, xa, xb, d, lz, Ok(zc), 0);
                self.wq(w, "White", &[[xa, DR, lz], [xa, d, lz], [xa, d, zc], [xa, DR, zc]], false);
                self.wq(w, "White", &[[xb, d, lz], [xb, DR, lz], [xb, DR, zc], [xb, d, zc]], false);
                self.rail(w, xa, xb, 0.22, lz, 1.0);
                let p = w.p(or(i % 2 != 0, xa + 0.45, xb - 0.45), 0.75, 0.0);
                self.b("Wood", p[0] - 0.26, p[1] - 0.26, lz, p[0] + 0.26, p[1] + 0.26, lz + 0.42, "b");
                self.r = Dice::at(p[0], p[1], lz);
                let g = self.leaf();
                self.blob(p[0], p[1], lz + 0.38, 0.36, 0.75, g, 5, 1.0);
                self.pend((xa + xb) / 2.0, w.p(0.0, 0.9, 0.0)[1], zc - 0.75, zc);
            }
        }
    }
    fn back(&mut self, i: i32, zs: f64, r: f64) {
        let [a, b] = self.x[i as usize];
        let (xa, xb, xm, ri, w, one) = (a + LW, b - LW, (a + b) / 2.0, r - LW, wall('N', self.yb), self.nf == 1);
        let zt = or(one, (zs - 0.75).min(3.2), self.zt(1) - LB);
        if self.m.l == 2 { // one flat wall
            self.pane(w, "Stone", xa, xb, 0.3, PV, zt);
            let dw = ((xb - xa) * 0.3).min(0.95); self.pane(w, "Wood", xm - dw, xm + dw, 0.26, PV, PV + 2.35);
            if one { self.archpane(w, "Glass", xa, xb, 0.3, zt, zs, ri) } else { self.upper(i, self.yb, 0, self.nf, zs, ri, 'N', true) }
            return;
        }
        self.wb(w, "Stone", xa, xb, 0.22, 0.4, PV, zt - or(one, 0.0, 0.03), "sib");
        let dw = ((xb - xa) * 0.3).min(0.95);
        self.wb(w, "Wood", xm - dw, xm + dw, 0.12, 0.22, PV, PV + 2.35, "ib");
        self.wb(w, "Frame", xm - 0.025, xm + 0.025, 0.09, 0.12, PV, PV + 2.35, "ibt");
        for e in [-1.0, 1.0] {
            self.wb(w, "White", xm + e * 0.14 - 0.025, xm + e * 0.14 + 0.025, 0.06, 0.12, PV + 0.9, PV + 1.5, "i");
            let c = xm + e * (dw + 0.05);
            self.wb(w, "Wood", c - 0.05, c + 0.05, 0.06, 0.22, PV, PV + 2.35, "ibt");
        }
        self.wb(w, "Frame", xm - dw - 0.2, xm + dw + 0.2, -0.45, 0.22, PV + 2.38, PV + 2.52, "i");
        if one {
            self.wb(w, "White", xa, xb, 0.12, 0.4, zt, zt + 0.08, "is");
            self.archpane(w, "Glass", xa, xb, 0.36, zt + 0.08, zs, ri);
            self.bars(w, xa, xb, 0.36, zt + 0.08, Err((zs, ri)), 0);
            self.wb(w, "Frame", xa, xb, 0.24, 0.38, zs - 0.05, zs + 0.05, "is");
        } else { self.upper(i, self.yb, 0, self.nf, zs, ri, 'N', true) }
    }
    /// Two mullions in a side bay.
    #[allow(clippy::too_many_arguments)]
    fn mull(&mut self, w: Wall, a: f64, l: f64, za: f64, zb: f64, d: f64) { for q in [1.0, 2.0] { let c = a + l * q / 3.0; self.wb(w, "Frame", c - 0.045, c + 0.045, d - 0.1, d + 0.02, za, zb, "tbi") } }
    /// One bay of one floor of a long wall; s = 1 looks east. Kinds: shop, win, door, trellis.
    fn sidebay(&mut self, i: i32, j: i32, s: i32, k: i32, kind: &str, open: bool) {
        let iu = i as usize;
        let xo = self.x[iu][or(s > 0, 1, 0)];
        let w = wall(or(s > 0, 'E', 'W'), xo);
        let (top, vault, z0) = (k == self.hh(i, j) - 1, self.hh(i, j) == self.nf, self.zt(k));
        let z1 = if top { if vault { self.zs[iu] - 0.5 } else { self.zt(k + 1) - 0.35 } } else { self.zt(k + 1) - LB };
        let (ya, yb, ps) = (self.y(j), self.y(j + 1), 0.3);
        let (first, end) = (j == 0 || !self.solid(i, j - 1, k), j == self.mm - 1);
        let (a, b) = (ya + or(first, DR, ps), yb - or(end, DR, ps));
        let (l, c, foot) = (b - a, (a + b) / 2.0, self.zt(k) - or(k > 0, LB, 0.0));
        if !first {
            self.wb(w, "White", ya - ps, ya + ps, 0.02, 0.5, foot, z1, "bti");
            if k == 0 { self.wb(w, "Stone", ya - ps - 0.05, ya + ps + 0.05, -0.03, 0.3, z0, z0 + 0.32, "ib") }
        }
        if !end && !(self.solid(i, j + 1, k) && !self.solid(i + s, j + 1, k)) {
            self.wb(w, "White", yb - ps, yb + DR + 0.05, 0.0, 0.5, foot, z1, "bt");
            if k == 0 { self.wb(w, "Stone", yb - ps - 0.05, yb + DR, -0.03, 0.3, z0, z0 + 0.32, "ib") }
        }
        if s > 0 && k == 0 && kind == "door" { self.info.doors.push([xo, c]) }
        let named = k == 0 && kind == "shop" && !open && first && !(0..self.n).contains(&(i + s));
        if named && self.m.l == 2 { self.board(w, c, (l * 0.38).min(1.4), -0.62, CZ + 0.15, CZ + 0.61, self.sign(i)) }
        if self.m.l == 2 { return self.farbay(w, a, b, z0, z1, k, kind, (open, top), self.sign(i)) }
        if k > 0 && first && j > self.jf[iu] { self.wb(w, "White", ya - ps, ya + DR, 0.0, 0.5, z0 - LB - 0.07, z0, "i") }
        if k > 0 {
            if kind == "door" { // the stair: a tall slot of glass between ribbed timber
                let e = (l * 0.2).min(0.5);
                self.flute(w, a, c - e, 0.3, z0 - LB, z1);
                self.flute(w, c + e, b, 0.3, z0 - LB, z1);
                self.pane(w, "Glass", c - e, c + e, GD, z0 - LB, z1);
                for u in [c - e, c + e] { self.wb(w, "White", u - 0.06, u + 0.06, 0.1, 0.46, z0 - LB, z1, "tbi") }
                self.wb(w, "Frame", c - e, c + e, 0.3, 0.46, z0 - 0.05, z0 + 0.08, "is");
                return;
            }
            self.wb(w, "White", a, b, 0.1, 0.46, z0 - LB - 0.07, z0 - LB, "is");
            let zg = if top {
                self.flute(w, a, b, 0.3, z0 - LB, z0);
                self.wb(w, "White", a, b, 0.08, 0.46, z0, z0 + 0.08, or(self.m.near(), "is", "isb"));
                self.rail(w, a, b, 0.16, z0 + 0.05, 0.95);
                z0 + 0.08
            } else {
                let zg = z0 + 0.75;
                self.flute(w, a, b, 0.3, z0 - LB, zg - 0.08);
                self.wb(w, "White", a, b, 0.08, 0.46, zg - 0.08, zg, or(self.m.near(), "is", "isb"));
                zg
            };
            self.pane(w, "Glass", a, b, GD, zg, z1);
            self.mull(w, a, l, zg, z1, GD);
            if kind == "trellis" && k == 1 {
                for q in 0..3 { let p = w.p(a + l * (q as f64 + 0.5) / 3.0, -0.02, 0.0); self.r = Dice::at(p[0], p[1], z0); let t = self.r.uniform(1.5, 2.6); let g = self.leaf(); self.blob(p[0], p[1], z0 - LB - 0.2, 0.36, t, g, 5, 1.25) }
            }
        } else if kind == "shop" {
            // the corner window runs round; a very narrow shop keeps a solid corner
            let mg = first && self.merge[iu][or(s > 0, 1, 0)];
            let yy = if mg { self.fg[iu] + 0.85 } else if first { self.fg[iu] + 0.88 } else { a };
            self.display(w, yy, b, 0.36, (i + j + 1) % 3, [mg, false], yy, b);
            if mg {
                self.wb(w, "Stone", a, yy, 0.24, 0.42, PV, PV + 0.36, "ibs");
                self.wb(w, "White", a, yy, 0.2, 0.42, PV + 0.36, PV + 0.43, "bs");
            } else if first { self.wb(w, "White", a - 0.02, yy, 0.1, 0.42, PV, HD, "ib") }
            self.wb(w, "Frame", a, b, 0.24, 0.4, HD, HD + 0.12, "is");
            self.pane(w, "Shop", a, b, 0.36, or(self.m.near(), HD + 0.12, HD), z1);
            if !self.m.near() && first { self.pane(w, "Show", a, yy, 0.36, PV, HD) }
            self.mull(w, a, l, HD + 0.12, z1, 0.36);
            let mt = self.sign(i);
            if !open { self.canopy(w, a, b, 0.3, -0.72, mt, 0.02) }
            // the corner shop's name on its long side
            if named { self.board(w, c, (l * 0.38).min(1.4), -0.62, CZ + 0.15, CZ + 0.61, mt) }
        } else if kind == "win" {
            self.wb(w, "Stone", a, b, 0.1, 0.46, z0, z0 + 0.55, "sib");
            self.wb(w, "White", a, b, 0.02, 0.46, z0 + 0.55, z0 + 0.63, "sib");
            self.pane(w, "Glass", a, b, GD, z0 + 0.63, z1);
            self.mull(w, a, l, z0 + 0.63, z1, GD);
            self.wb(w, "Frame", a, b, GD - 0.12, GD + 0.02, HD, HD + 0.1, "is");
        } else { // wall below, a strip of light under the beam: the shell floats on it
            let t = z1 - 0.62;
            self.pane(w, "Glass", a, b, GD, t, z1);
            self.mull(w, a, l, t, z1, GD);
            self.wb(w, "White", a, b, 0.1, 0.46, t - 0.08, t, "is");
            if kind == "door" {
                let dw = (l * 0.28).min(0.8);
                self.flute(w, a, c - dw - 0.12, 0.32, z0, t - 0.08);
                self.flute(w, c + dw + 0.12, b, 0.32, z0, t - 0.08);
                for (q0, q1) in [(a, c - dw - 0.12), (c + dw + 0.12, b)] { self.wb(w, "White", q0, q1, 0.12, 0.46, z0, z0 + 0.2, "isb") }
                self.pane(w, "Lit", c - dw, c + dw, 0.4, HD - 0.1, t - 0.08);
                self.wb(w, "Wood", c - dw, c + dw, 0.24, 0.4, z0, HD - 0.1, "sib");
                self.wb(w, "Glass", c - 0.28, c + 0.28, 0.2, 0.25, z0 + 1.1, HD - 0.4, "ib");
                self.wb(w, "White", c + dw - 0.2, c + dw - 0.15, 0.18, 0.24, z0 + 0.8, z0 + 1.05, "i");
                for u in [c - dw - 0.06, c + dw + 0.06] { self.wb(w, "White", u - 0.06, u + 0.06, 0.1, 0.46, z0, t - 0.08, "tbi") }
                self.wb(w, "Frame", c - dw - 0.17, c + dw + 0.17, -0.55, 0.4, HD - 0.1, HD + 0.03, "i");
            } else {
                self.wb(w, "Stone", a, b, 0.16, 0.46, z0, t - 0.08, "sib");
                let (q0, q1) = (a + 0.12, b - 0.12);
                if self.m.l == 1 { return self.wb(w, "Leaf", q0, q1, -0.28, 0.16, z0, z0 + 0.38 + (t - z0 - 0.4) * 0.74, "bi") }
                for q in 0..6 { let u = q0 + (q1 - q0) * q as f64 / 5.0; self.wb(w, "Wood", u - 0.035, u + 0.035, 0.04, 0.12, z0 + 0.3, t - 0.12, "bi") }
                for zz in [1.2, 2.2] { self.wb(w, "Wood", q0, q1, 0.02, 0.06, zz, zz + 0.07, "i") }
                if s > 0 { self.planter(xo - 0.04, a + 0.05, xo + 0.5, b - 0.05, z0, 0.45, false) } else { self.planter(xo - 0.33, a + 0.05, xo + 0.04, b - 0.05, z0, 0.45, false) }
                let n = rnd(l / 0.62).max(3);
                for q in 0..n { let p = w.p(q0 + (q1 - q0) * (q as f64 + 0.5) / n as f64, -0.02, 0.0); self.r = Dice::at(p[0], p[1], z0); let t = (t - z0 - 0.4) * self.r.uniform(0.62, 1.0); let g = self.leaf(); self.blob(p[0], p[1], z0 + 0.38, 0.36, t, g, 5, 1.2) }
            }
        }
    }
    /// A side bay seen from afar: a few flat panes in one plane, between the same piers.
    #[allow(clippy::too_many_arguments)]
    fn farbay(&mut self, w: Wall, a: f64, b: f64, z0: f64, z1: f64, k: i32, kind: &str, (open, top): (bool, bool), mt: &str) {
        let c = (a + b) / 2.0;
        let (low, t) = match (k, kind) { (0, "shop") => ("Show", HD), (0, "win") => ("Band", z0 + 0.9), (0, "door") => ("Wood", z1 - 0.66), (0, _) => ("Leaf", z1 - 1.2), (_, "door") => ("Slat", z1), _ => ("Band", z0 + or(top, 0.4, 1.0)) };
        self.pane(w, low, a, b, or(low == "Leaf", 0.1, 0.3), or(k > 0, z0 - LB - 0.07, z0), t);
        if t < z1 { self.pane(w, "Glass", a, b, 0.3, or(low == "Leaf", t - 0.25, t), z1) } else { self.pane(w, "Glass", c - 0.5, c + 0.5, 0.26, z0 - LB, z1) }
        if k == 0 && kind == "shop" && !open { self.canopy(w, a, b, 0.3, -0.72, mt, 0.02) }
        if k == 0 && kind == "door" { self.wb(w, "Frame", c - 0.97, c + 0.97, -0.55, 0.3, HD - 0.1, HD + 0.03, "i") }
        if k == 1 && kind == "trellis" { self.pane(w, "Leaf", a + 0.3, b - 0.3, 0.1, z0 - LB, z0 + 1.2) }
    }
    /// The market: folding doors stacked against the piers, a glass head, a stall and its goods.
    #[allow(clippy::too_many_arguments)]
    fn stall(&mut self, i: i32, y: f64, yy: f64, gi: f64, zz: f64, rr: f64, one: bool) {
        let [a, b] = self.x[i as usize];
        let (xm, hw, zt, mt) = ((a + b) / 2.0, (b - a) / 2.0, or(one, 3.2, 3.0), self.sign(i));
        self.b("Frame", a + LW, y + 0.2, zt + 0.02, b - LW, y + 0.36, zt + 0.2, "");
        // the hall's name over its way in: in the glass head, or on the beam of the floor above
        let (d, z0, z1) = if one { (0.12, zt + 0.02, zt + 0.48) } else if zz < self.zs[i as usize] - 0.1 && self.hh(i, self.jf[i as usize]) == 1 { (-0.07, self.zt(1) - 0.42, self.zt(1) - 0.02) } else { (0.0, self.zt(1) - 0.46, self.zt(1) - 0.08) };
        self.board(wall('S', y), xm, ((b - a - 2.0 * LW) * 0.38).min(1.9), d, z0, z1, mt);
        if one {
            let w = wall('S', gi);
            self.archpane(w, "Glass", a + LW, b - LW, 0.0, zt + 0.2, zz, rr - LW);
            let mut q = vec![[a + LW, 0.05, zt + 0.2], [b - LW, 0.05, zt + 0.2]];
            q.extend(arc(xm, hw - LW, rr - LW, zz, self.segs()).iter().rev().map(|c| [c[0], 0.05, c[1]]));
            self.wq(w, "Glass", &q, true);
            self.bars(w, a + LW, b - LW, 0.0, zt + 0.2, Err((zz, rr - LW)), 0);
        }
        for (sd, x0) in [(1.0, a + LW + 0.1), (-1.0, b - LW - 0.1)] {
            if !self.m.near() { self.b("Wood", x0 - sd * 0.04, y - 0.5, PV, x0 + sd * 0.36, y + 0.5, zt, "b"); continue }
            for e in 0..2 {
                let (xx, c, t) = (x0 + sd * e as f64 * 0.32, 0.045, 0.1 * e as f64);
                let (ya, yb) = (y - 0.55 + t, y + 0.45 + t);
                for (f0, f1, e0, e1) in [(ya, ya + 0.13, PV + 0.02, zt), (yb - 0.13, yb, PV + 0.02, zt), (ya + 0.13, yb - 0.13, PV + 0.02, PV + 1.15), (ya + 0.13, yb - 0.13, zt - 0.16, zt), (ya + 0.13, yb - 0.13, PV + 2.0, PV + 2.1)] {
                    self.b("Wood", xx - c, f0, e0, xx + c, f1, e1, or(f0 == ya || f1 == yb, "", "fk"))
                }
                self.b("Shop", xx - 0.012, ya + 0.13, PV + 1.15, xx + 0.012, yb - 0.13, zt - 0.16, "fkbt");
            }
        }
        let w = (b - a) * 0.27;
        if self.m.mid() { self.b("Wood", xm - w, yy - 0.45, PV, xm + w, yy + 0.45, PV + 0.9, "b") }
        self.b("White", xm - w - 0.08, yy - 0.53, PV + 0.9, xm + w + 0.08, yy + 0.53, PV + 0.97, "");
        for e in 0..or(self.m.near(), 5, 0) {
            let c = xm - w + 0.15 + (2.0 * w - 0.3) * (e as f64 + 0.5) / 5.0;
            self.b(["Green2", "SignB", "White", "Green", "SignA"][((e + i) % 5) as usize], c - w * 0.17, yy - 0.45, PV + 0.97, c + w * 0.17, yy + 0.15, PV + 1.12 + 0.08 * (e % 2) as f64, "b");
        }
        for e in [-1.0, 1.0] { let c = xm + e * (w - 0.05); self.b("Frame", c - 0.04, yy + 0.3, PV + 0.97, c + 0.04, yy + 0.38, PV + 2.5, "b") }
        let q = [[xm - w - 0.2, yy - 0.95, PV + 2.2], [xm + w + 0.2, yy - 0.95, PV + 2.2], [xm + w + 0.2, yy + 0.5, PV + 2.65], [xm - w - 0.2, yy + 0.5, PV + 2.65]];
        let u = q.map(|c| [c[0], c[1], c[2] - 0.08]);
        self.m.poly(mt, &q);
        if self.m.l == 2 { return }
        self.m.poly(mt, &[u[3], u[2], u[1], u[0]]);
        self.m.poly(mt, &[q[2], q[1], u[1], u[2]]);
        self.m.poly(mt, &[q[0], q[3], u[3], u[0]]);
        self.m.poly(mt, &[q[3], q[2], u[2], u[3]]);
        self.b(mt, xm - w - 0.2, yy - 0.98, PV + 1.98, xm + w + 0.2, yy - 0.94, PV + 2.22, "");
    }

    // ------------------------------------------------------------------ build
    fn body(&mut self) {
        let (w, d) = (self.w, self.d);
        self.m.prism("Paving", &rect(-w / 2.0, -d / 2.0, w / 2.0, d / 2.0), 0.0, PV, Some("Paving"), None);
        for i in 0..self.n {
            self.fronts(i);
            let (zs, r) = (self.zs[i as usize], self.rise[i as usize]);
            self.portal(i, self.yb, 1, PV, zs, r, None, LW);
            self.back(i, zs, r);
            self.shell(i);
            self.sides(i);
        }
    }
    /// Every front of one vault, one at each step of its height.
    fn fronts(&mut self, i: i32) {
        let iu = i as usize;
        let ([a, b], zs, r, mg) = (self.x[iu], self.zs[iu], self.rise[iu], self.merge[iu]);
        let (xm, hw) = ((a + b) / 2.0, (b - a) / 2.0);
        let door = match mg { [true, true] => 'C', [_, true] => 'L', [true, _] => 'R', _ => or(i % 2 == 0, 'C', 'R') };
        let mt = self.sign(i);
        let mut k0 = 0;
        for j in self.jf[iu]..self.mm {
            let k1 = self.hh(i, j);
            if k1 <= k0 { continue }
            let (y, op, v) = (self.y(j), self.opn(i, j) && k0 == 0, k1 == self.nf);
            let zt1 = self.zt(k1);
            let (zz, rr) = or(v, (zs, r), (zt1 - 1.2, 1.15));
            let tp = (!v).then_some(zt1);
            let flat = !v && k1 - k0 == 1;
            let shop = Shop { top: (k1 > 1 || flat).then_some(self.zt(1) - LB), hood: or(i % 2 != 0, "awning", "slab"), door, mg, v: i % 3 };
            if !op {
                self.portal(i, y, -1, self.zt(k0), zz, rr, tp, LW);
                if k0 == 0 { self.shopfront(i, y, 0.42, zz, rr - LW, shop) }
                if k1 > 1 { self.upper(i, y, k0, k1, or(flat, zt1 - LB + 0.01, zz), or(flat, 0.02, rr - LW), 'S', k0 == 0) }
            } else {
                let (y2, f, one) = (self.y(j + 1), self.zt(1) - 0.21, k1 == 1 && v);
                self.portal(i, y, -1, PV, zz, rr, tp, or(self.gr == 3, 0.62 + ((zz - self.nf as f64 * FL - 0.38) * 0.08).max(0.0), LW)); // a taller arch stands on stouter columns
                if one { // the shell seen from below
                    let k = self.segs(); self.strip("Wood", &arc(xm, hw - LW, rr - LW, zz, k), y + DR, y2 + 0.5, true);
                    for (q0, q1) in [(a + 0.03, a + LW), (b - LW, b - 0.03)] { self.b("White", q0, y + DR, zz - 0.52, q1, y2, zz - 0.02, "t") }
                } else {
                    let (ya, yb) = (y + DR - 0.1, y2 + 0.5);
                    let e = or(self.m.l == 2, 0.34, 0.12); self.m.quad("Wood", [a + e, ya, f - 0.2], [a + e, yb, f - 0.2], [b - e, yb, f - 0.2], [b - e, ya, f - 0.2]);
                    if k1 > 1 { self.b("White", a + LW, y + 0.05, self.zt(1) - LB - 0.1, b - LW, y + DR, self.zt(1) + 0.02, ""); self.upper(i, y, 1, k1, zz, rr - LW, 'S', true) }
                }
                for (q0, q1) in [(a, a + LW), (b - LW, b)] {
                    self.b("White", q0, y2, PV, q1, y2 + DR + 0.03, or(one, zz - 0.49, f + 0.02), or(self.m.l == 2, "b", "bt"));
                    if one { self.b("White", q0.max(a + 0.03), y2, zz - 0.49, q1.min(b - 0.03), y2 + DR + 0.03, zz - 0.02, "bt") }
                    if self.m.mid() { self.b("Stone", q0 - 0.05, y2 - 0.05, PV, q1 + 0.05, y2 + DR + 0.05, PV + 0.32, "b") }
                }
                self.shopfront(i, y2, 0.3, zz, rr - LW, Shop { top: (!one).then_some(f - 0.2), hood: "", ..shop });
                let (ty, ty2) = (y + DR + (self.p - DR) * 0.34, y + DR + (self.p - DR) * 0.7);
                if self.gr == 2 { self.stall(i, y, y + self.p * 0.55, y + 0.3, zz, rr, one) }
                else { // the arcade: a sign hung from a tie, warm lamps
                    let zt = or(one, zz - 0.12, f - 0.2);
                    if one { for t in [ty, ty2] { self.b("Frame", a + LW, t - 0.04, zt, b - LW, t + 0.04, zt + 0.08, "") } }
                    let sh = (hw * 0.42).min(1.2);
                    self.board(wall('S', ty), xm, sh, 0.0, 2.72, 3.14, mt);
                    for e in [-1.0, 1.0] { let c = xm + e * (sh - 0.2); self.b("Frame", c - 0.02, ty - 0.02, 3.14, c + 0.02, ty + 0.02, zt, "bt"); self.pend(xm + e * hw * 0.42, ty2, 2.75, zt) }
                }
            }
            k0 = k1;
        }
    }
    /// The shell, its ribs, its slot of light from arch to arch.
    fn shell(&mut self, i: i32) {
        let iu = i as usize;
        let ([a, b], zs, r, jv) = (self.x[iu], self.zs[iu], self.rise[iu], self.jv[iu]);
        let (xm, hw) = ((a + b) / 2.0, (b - a) / 2.0);
        let (y0, y1, gl) = (self.y(jv) + DR, self.yb - DR, self.glassv.contains(&i));
        if self.m.l == 2 { // its great ribs as bands, the small ones in its colour
            self.strip(or(gl, "Sky", "Vault"), &arc(xm, hw - 0.26, r - 0.22, zs, self.segs()), y0, y1, false);
            let (e, z, rw) = ((hw * 0.2).min(0.5), zs + r - 0.14, 0.24);
            for j in jv + 1..self.mm {
                let big = self.rib(j);
                if !gl && !big { continue }
                // on the shell's own flats, so that no edge stands off it
                let (yy, o) = (self.y(j), arc(xm, hw - 0.2, r - 0.16, zs, self.segs()));
                if gl { self.strip("Rim", &o, yy - or(big, 0.24, 0.11), yy + or(big, 0.24, 0.11), false); continue }
                let t = (e + 0.24) / (o[o.len() / 2 - 1][0] - xm).abs();
                let c = o.len() / 2;
                let g = [c - 1, c + 1].map(|q| [o[c][0] + (o[q][0] - o[c][0]) * t, o[c][1] + (o[q][1] - o[c][1]) * t]);
                let (l, h) = ([&o[..c], &[g[0]]].concat(), [&[g[1]], &o[c + 1..]].concat());
                self.strip("Rim", &l, yy - rw, yy + rw, false);
                self.strip("Rim", &h, yy - rw, yy + rw, false);
            }
            if gl {
                let (o, h) = (arc(xm, hw - 0.12, r - 0.08, zs, self.segs()), self.segs() / 2);
                let on = |a: usize, b: usize| [(o[a][0] + o[b][0]) / 2.0, (o[a][1] + o[b][1]) / 2.0];
                for (c, t) in [(on(1, h - 1), 0.09), (o[h], 0.0), (on(h + 1, 2 * h - 1), -0.09)] {
                    self.m.quad("White", [c[0] - 0.11, y0, c[1] - t], [c[0] + 0.11, y0, c[1] + t], [c[0] + 0.11, y1, c[1] + t], [c[0] - 0.11, y1, c[1] - t]);
                }
            }
            if !gl { self.m.quad("Sky", [xm - e, y0, z], [xm + e, y0, z], [xm + e, y1, z], [xm - e, y1, z]);
                for (a, b) in [(xm - e - rw, xm - e), (xm + e, xm + e + rw)] { self.m.quad("White", [a, y0, z - 0.02], [b, y0, z - 0.02], [b, y1, z - 0.02], [a, y1, z - 0.02]) }
            }
            return;
        }
        let s = arc(xm, hw - 0.26, r - 0.28, zs, 24);
        if !self.m.near() { self.strip(or(gl, "Sky", "Vault"), &arc(xm, hw - 0.26, r - 0.28, zs, 8), y0, y1, false) }
        else if gl { for k in (0..24).step_by(2) { let (c, d) = (s[k], s[k + 2]); self.m.quad("Sky", [c[0], y0, c[1]], [d[0], y0, d[1]], [d[0], y1, d[1]], [c[0], y1, c[1]]) } }
        else { self.strip("Vault", &s, y0, y1, false) }
        let (nb, zc, k2) = (self.mm - jv, zs + r - 0.28, or(hw < 3.6, 12, 16));
        let (sk, e) = (k2 / 2 - 1, (hw * 0.2).min(0.5));
        let lip = e + 0.17;
        let (so, o) = (arc(xm, hw - 0.28, r - 0.3, zs, k2), arc(xm, hw - 0.06, r - 0.08, zs, k2));
        for q in 1..nb {
            let yy = self.y(jv) + (self.yb - self.y(jv)) * q as f64 / nb as f64;
            let small = !self.rib(jv + q);
            if small && !gl { continue }
            if self.m.l == 1 { // the ribs as flat bands
                let (w, h) = or(small, (0.07, 0.16), (0.23, 0.06));
                let t = if gl { PI / 2.0 } else { (lip / (hw - h)).acos() };
                for (a, b) in [(0.0, t), (PI - t, PI)] { let o = part(xm, hw - h, r - h - 0.02, zs, a, b, 3); self.strip("Rim", &o, yy - w, yy + w, false) }
                if !gl { self.m.quad("White", [xm - e, yy - 0.08, zc + 0.16], [xm + e, yy - 0.08, zc + 0.16], [xm + e, yy + 0.08, zc + 0.16], [xm - e, yy + 0.08, zc + 0.16]) }
                continue;
            }
            if small {
                let (w, o) = (0.07, arc(xm, hw - 0.18, r - 0.2, zs, k2));
                self.strip("Rim", &o, yy - w, yy + w, false);
                self.face("White", &so, &o, yy - w, -1);
                self.face("White", &so, &o, yy + w, 1);
                continue;
            }
            let w = 0.24;
            for (f, t) in if gl { vec![(0, k2)] } else { vec![(0, sk), (sk + 2, k2)] } {
                self.strip("Rim", &o[f..=t], yy - w, yy + w, false);
                self.face("White", &so[f..=t], &o[f..=t], yy - w, -1);
                self.face("White", &so[f..=t], &o[f..=t], yy + w, 1);
            }
            if !gl {
                for (sg, k) in [(1, sk), (-1, sk + 2)] {
                    let (c, d) = (o[k], so[k]);
                    let mut t = [[d[0], yy - w, d[1]], [d[0], yy + w, d[1]], [c[0], yy + w, c[1]], [c[0], yy - w, c[1]]];
                    if sg < 0 { t.reverse() }
                    self.m.poly("White", &t);
                }
                self.b("White", xm - e, yy - 0.07, zc, xm + e, yy + 0.07, zc + 0.16, "");
            }
        }
        if gl { for k in [6, 12, 18] {
            let c = s[k];
            if self.m.l == 1 { let t = or(k == 12, 0.0, or(k < 12, -0.05, 0.05)); self.m.quad("White", [c[0] - 0.08, y0, c[1] + 0.1 + t], [c[0] + 0.08, y0, c[1] + 0.1 - t], [c[0] + 0.08, y1, c[1] + 0.1 - t], [c[0] - 0.08, y1, c[1] + 0.1 + t]) }
            self.b("White", c[0] - 0.07, y0, c[1] - 0.05, c[0] + 0.07, y1, c[1] + 0.1, "b") } }
        else {
            for s in [-1.0, 1.0] { self.b("White", xm + s * e, y0, zc - 0.14, xm + s * lip, y1, zc + 0.15, "b") }
            self.m.quad("Sky", [xm - e, y0, zc + 0.08], [xm + e, y0, zc + 0.08], [xm + e, y1, zc + 0.08], [xm - e, y1, zc + 0.08]);
        }
    }
    /// Long walls and the beams the shell sits on.
    fn sides(&mut self, i: i32) {
        let iu = i as usize;
        let ([a, b], zs) = (self.x[iu], self.zs[iu]);
        let (jv, nf, m) = (self.jv[iu], self.nf, self.mm);
        for (s, o, xo) in [(1, i + 1, b), (-1, i - 1, a)] {
            let sf = s as f64;
            let free = !(0..self.n).contains(&o);
            let mut run: Vec<(f64, f64, bool)> = vec![];
            for j in self.jf[iu]..m {
                let both = !free && self.hh(o, j) > 0;
                for k in 0..self.hh(i, j) {
                    if self.solid(i, j, k) && !self.solid(o, j, k) { let q = self.skind(i, j, s, free); let op = !free && self.opn(o, j); self.sidebay(i, j, s, k, q, op) }
                }
                if j >= jv {
                    let lo = if both { if self.hh(o, j) == nf { zs.min(self.zs[o as usize]) } else { self.zt(self.hh(o, j)) } } else { -1.0 };
                    let (ya, yb) = (self.y(j) + or(j == jv, DR, 0.0), self.y(j + 1) - or(j == m - 1, DR, 0.0));
                    match run.last_mut() { Some(q) if q.2 == both => q.1 = yb, _ => run.push((ya, yb, both)) }
                    if both && lo > nf as f64 * FL - 0.1 && zs > lo + 0.05 { // the taller vault rises out of the valley: a pale sill, then glass
                        let (w, g, op) = (wall(or(s > 0, 'E', 'W'), xo), zs - 0.5 > lo + 0.3, self.opn(i, j) && nf == 1);
                        self.wb(w, "White", ya, yb, -0.03, 0.2, or(op, 2.95, lo - 0.3), or(g, lo + 0.06, zs - 0.49), or(op, "s", "ibs"));
                        if self.m.l == 2 { self.pane(w, "White", ya, yb, -0.03, lo - 0.3, lo + 0.06) }
                        if g {
                            self.pane(w, "Glass", ya, yb, or(self.m.l == 2, 0.0, 0.12), lo + 0.05, zs - 0.5);
                            self.bars(w, ya, yb, 0.12, lo + 0.05, Ok(zs - 0.5), 3);
                            if op { self.wq(w, "Glass", &[[ya, 0.16, lo + 0.05], [yb, 0.16, lo + 0.05], [yb, 0.16, zs - 0.5], [ya, 0.16, zs - 0.5]], true) }
                            if j > jv { let y = self.y(j); self.wb(w, "White", y - 0.17, y + 0.17, -0.02, 0.24, lo - 0.3, zs - 0.5, "tbi") }
                        }
                    }
                } else if self.hh(i, j) > 0 && !(both && self.hh(o, j) >= self.hh(i, j)) {
                    let z = self.zt(self.hh(i, j));
                    let y0 = self.y(j) + or(j == 0 || self.hh(i, j) > self.hh(i, j - 1), DR, 0.0);
                    self.kerb("White", xo - sf * 0.4, y0, z - 0.42, xo + sf * 0.14, self.y(j + 1), z);
                }
            }
            for (ya, yb, both) in run {
                if self.m.l == 2 { // its face and the lit strip of its top beside the shell
                    let (e, w) = (or(both, 0.0, 0.14), wall(or(s > 0, 'E', 'W'), xo));
                    self.pane(w, "White", ya, yb, -e, zs - 0.5, zs);
                    let (x0, x1) = (xo - or(s > 0, 0.45, e), xo + or(s > 0, e, 0.45));
                    self.m.quad("White", [x0, ya, zs], [x1, ya, zs], [x1, yb, zs], [x0, yb, zs]);
                    continue
                }
                self.b("White", xo - sf * 0.42, ya, zs - 0.5, xo + or(both, 0.0, sf * 0.14), yb, zs, "")
            }
        }
    }
    /// An edge of a roof: a box at every level of detail, from afar without its underside.
    #[allow(clippy::too_many_arguments)]
    fn kerb(&mut self, mat: &str, x0: f64, y0: f64, z0: f64, x1: f64, y1: f64, z1: f64) {
        if self.m.mid() { return self.b(mat, x0, y0, z0, x1, y1, z1, or(self.m.near(), "", "b")) }
        let (x0, x1) = (x0.min(x1), x0.max(x1));
        self.m.prism(mat, &rect(x0, y0, x1, y1), z0, z1, None, None);
        self.m.quad(mat, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    }
    /// A climber hanging in a slot from the planted valley down to its bed.
    fn climb(&mut self, x: f64, y: f64, za: f64, zb: f64) {
        let c = rnd((zb - za) / 1.5).max(1);
        let e = (zb - za) / c as f64;
        if !self.m.near() { return self.wb(wall('S', y), "Leaf", x - 0.33, x + 0.33, -0.2, 0.08, za, zb + 0.1, "b") }
        for q in 0..c {
            self.r = Dice::at(x, y, za + q as f64);
            let px = x + self.r.uniform(-0.08, 0.08);
            let r = 0.36 * self.r.uniform(0.85, 1.05);
            let g = self.leaf();
            self.blob(px, y, za + e * q as f64 - 0.1, r, e + 0.3, g, 5, 0.75)
        }
    }
    /// The channels between the vaults.
    fn channels(&mut self) {
        let (n, m, nf) = (self.n, self.mm, self.nf);
        for i in 0..n - 1 {
            let (iu, x0, x1) = (i as usize, self.x[i as usize][1], self.x[i as usize + 1][0]);
            let (xc, low) = ((x0 + x1) / 2.0, self.zs[iu].min(self.zs[iu + 1]));
            for j in 0..m {
                let q = self.hh(i, j).min(self.hh(i + 1, j));
                if q == 0 { continue }
                let z = or(q == nf, low, self.zt(q));
                let pq = if j > 0 { self.hh(i, j - 1).min(self.hh(i + 1, j - 1)) } else { 0 };
                let mut ed = 0.0;
                if q > pq {
                    let y = self.y(j);
                    let op = self.gr > 1 && pq == 0 && (self.opn(i, j) || self.opn(i + 1, j));
                    let yw = y + DR - 0.03;
                    ed = DR + 0.2;
                    let zb = if op { or(q > 1, FL, z) - or(self.m.l == 2, 0.6, 0.55) } else { self.zt(pq) };
                    let w = wall('S', yw);
                    self.wb(w, "Stone", x0, x1, 0.0, 0.24, zb, z, or(op, "", "sb"));
                    if op {
                        self.b("Wood", x0, yw + 0.2, zb + 0.02, x1, self.y(j + 1) + 0.3, zb + 0.1, "t");
                        if self.solid(i, j + 1, 0) && self.solid(i + 1, j + 1, 0) { let t = self.y(j + 1) + 0.1; self.b("Stone", x0 - 0.01, t, PV, x1 + 0.01, t + 0.3, zb + 0.2, "b"); self.lamp(xc, t, 2.2) }
                    }
                    let za = zb.max(self.zt(pq));
                    if i % 2 == 1 || (op && q == 1) { self.climb(xc, yw - 0.1, za + or(op, 0.0, 0.35), z) }
                    else { // a slot of glass from the bed to the valley
                        let e0 = za + or(pq == 0 && !op, 0.5, 0.1);
                        self.pane(w, "Glass", x0 + 0.14, x1 - 0.14, -0.03, e0, z - 0.25);
                        for u in [x0 + 0.1, x1 - 0.1] { self.wb(w, "Frame", u - 0.05, u + 0.05, -0.1, 0.0, e0, z - 0.25, "bi") }
                        self.wb(w, "White", x0, x1, -0.12, 0.0, z - 0.25, z - 0.1, "is");
                        let c = rnd((z - e0) / 1.6);
                        for k in 1..c { let zz = e0 + (z - 0.25 - e0) * k as f64 / c as f64; self.wb(w, "Frame", x0 + 0.14, x1 - 0.14, -0.09, 0.0, zz - 0.04, zz + 0.04, "is") }
                    }
                    if pq == 0 && !op {
                        self.planter(x0, y + 0.02, x1, yw, PV, 0.5, true);
                        self.lamp(x0 - LW / 2.0, y, 2.3);
                        if i == n - 2 { self.lamp(x1 + LW / 2.0, y, 2.3) }
                    } else if pq == 0 { self.planter(x0 + 0.02, y - 0.1, x1 - 0.02, y + DR + 0.2, PV, 0.5, true) }
                }
                if q == nf || self.hh(i, j) != self.hh(i + 1, j) {
                    let (ya, yb) = (self.y(j) + ed, self.y(j + 1) - or(j == m - 1, DR + 0.1, 0.0));
                    if self.m.l == 2 { // up against a taller vault it leans on its wall
                        let [t0, t1] = [i, i + 1].map(|o| or(j >= self.jv[o as usize] && self.zs[o as usize] > z + 0.6, z + 0.45, z - 0.01));
                        self.m.quad("Moss", [x0, ya, t0], [x1, ya, t1], [x1, yb, t1], [x0, yb, t0]); continue }
                    self.m.quad("Green", [x0, ya, z - 0.22], [x1, ya, z - 0.22], [x1, yb, z - 0.22], [x0, yb, z - 0.22]);
                    for e in 0..3 {
                        self.r = Dice::at(xc, ya + e as f64, z);
                        if self.r.random() < 0.12 { continue }
                        let rr = self.r.uniform(0.36, 0.5);
                        let px = xc + self.r.uniform(-0.06, 0.06);
                        let py = ya + (yb - ya) * (e as f64 + 0.5) / 3.0 + self.r.uniform(-0.15, 0.15);
                        let t = self.r.uniform(0.5, 1.0);
                        let g = self.leaf();
                        if self.m.l == 1 { self.hedge(g, px - rr * 0.95, py - rr * 1.3, px + rr * 0.95, py + rr * 1.3, z - 0.22, t); continue }
                        self.bush(px, py, z - 0.26, rr, t, g, 1.35, 5, false);
                    }
                }
            }
            if self.hh(i, m - 1) > 0 && self.hh(i + 1, m - 1) > 0 {
                let w = wall('N', self.yb - DR + 0.03);
                self.wb(w, "Stone", x0, x1, 0.0, 0.24, PV, low, "sb");
                self.wb(w, "Frame", xc - 0.2, xc + 0.2, -0.24, 0.0, low - 0.55, low - 0.2, "i");
                self.wb(w, "Frame", xc - 0.07, xc + 0.07, -0.16, -0.02, PV, low - 0.55, "tb");
            }
        }
    }
    /// Terraces: paving, a planted edge, the skeleton of the vault as a pergola.
    fn terraces(&mut self) {
        let (n, m, nf) = (self.n, self.mm, self.nf);
        for i in 0..n {
            let iu = i as usize;
            let [a, b] = self.x[iu];
            let xm = (a + b) / 2.0;
            let mut j = self.jf[iu];
            while j < m && self.hh(i, j) < nf {
                let k = self.hh(i, j);
                let mut j1 = j;
                while j1 < m && self.hh(i, j1) == k { j1 += 1 }
                let (z, ya, yb) = (self.zt(k), self.y(j), self.y(j1));
                let same = |o: i32| (0..n).contains(&o) && self.hh(o, j) == k && self.hh(o, j1 - 1) == k;
                let (rg, lg) = (same(i + 1), same(i - 1));
                let x1 = if rg { self.x[iu + 1][0] } else { b };
                let hi = [(1.0, i + 1, b, rg), (-1.0, i - 1, a, lg)].map(|(s, o, xo, g)| (s, xo, g, (0..n).contains(&o) && self.hh(o, j) > k));
                self.m.quad("Paving", [a, ya, z + 0.03], [x1, ya, z + 0.03], [x1, yb + 0.64, z + 0.03], [a, yb + 0.64, z + 0.03]);
                self.kerb("White", a - or(lg, 0.0, 0.16), ya - 0.12, z - 0.12, x1 + or(rg, 0.0, 0.16), ya + 0.3, z + 0.3);
                self.planter(or(lg, a + 0.1, a + 0.35), ya + 0.3, or(rg, x1 - 0.1, b - 0.35), ya + 1.35, z + 0.02, 0.5, true);
                for (s, xo, joined, high) in hi {
                    if joined { continue }
                    if !high { self.kerb("White", xo - s * 0.32, ya + 0.3, z, xo + s * 0.16, yb, z + 0.3) }
                    if high { continue }
                    if s > 0.0 { self.planter(xo - 0.95, ya + 1.45, xo - 0.32, yb - 0.3, z + 0.02, 0.45, true) } else { self.planter(xo + 0.32, ya + 1.45, xo + 0.95, yb - 0.3, z + 0.02, 0.45, true) }
                }
                if i % 2 == or(n % 2 == 0, 0, 1) || n < 3 {
                    let (r, zh, c, hw, y0) = (self.rise[iu], z + 2.55, 2 * (j1 - j) - 1, (b - a) / 2.0 - 0.45, ya + 1.7);
                    let (o, inn) = (arc(xm, hw, r * 0.8, zh, 8), arc(xm, hw - 0.2, r * 0.8 - 0.2, zh, 8));
                    for q in 0..=c {
                        let yy = y0 + (yb - 0.4 - y0) * q as f64 / c as f64;
                        if self.m.l == 2 { if q % 2 == 0 { continue } let o = arc(xm, hw, r * 0.8, zh, 4); for back in [false, true] { self.strip("White", &[[o[0][0], z], o[0], o[1], o[2], o[3], o[4], [o[4][0], z]], yy - 0.2, yy + 0.2, back) } continue }
                        self.strip("White", &o, yy - 0.12, yy + 0.12, false);
                        if self.m.l == 1 { for s in [-1.0, 1.0] { self.b("White", xm + s * (hw - 0.21), yy - 0.12, z, xm + s * hw, yy + 0.12, zh, "bt") } continue }
                        self.face("White", &inn, &o, yy - 0.12, -1);
                        self.face("White", &inn, &o, yy + 0.12, 1);
                        self.strip("White", &inn, yy - 0.12, yy + 0.12, true);
                        for s in [-1.0, 1.0] { self.b("White", xm + s * (hw - 0.21), yy - 0.12, z, xm + s * hw, yy + 0.12, zh, "bt") }
                    }
                    if self.m.l == 1 { for e in [1, 7] { let (a, t) = (o[e][0], o[e][1]); self.m.quad("White", [a - 0.1, y0, t], [a + 0.1, y0, t], [a + 0.1, yb - 0.3, t], [a - 0.1, yb - 0.3, t]) } }
                    for e in [1, 3, 5, 7] { self.b("White", o[e][0] - 0.06, y0 - 0.12, o[e][1] - 0.2, o[e][0] + 0.06, yb - 0.28, o[e][1] - 0.05, "") }
                    // a vine along each side of the ridge, the two in turn
                    let t = rnd((yb - y0) / 0.62).max(4);
                    for e in 0..t {
                        let (q, yy) = (or(e % 2 == 0, 5, 3), y0 + 0.2 + (yb - 0.8 - y0) * e as f64 / (t - 1) as f64);
                        self.r = Dice::at(o[q][0], yy, z);
                        let (u, v) = (self.r.uniform(0.5, 0.72), self.r.uniform(0.5, 0.7));
                        let g = self.leaf();
                        self.blob(o[q][0], yy, o[q][1] - 0.34, u, v, g, 5, 1.2);
                    }
                    if self.m.l == 2 { for q in [3, 5] { let (a, b, t) = (o[q][0] - 0.5, o[q][0] + 0.5, o[q][1] + 0.2); self.m.quad(or(q == 3, "Leaf", "Green2"), [a, y0, t], [b, y0, t], [b, yb - 0.4, t], [a, yb - 0.4, t]) } }
                    self.table(xm, y0 + (yb - y0) * 0.5, z + 0.03, "");
                } else {
                    self.tree(xm - 0.6, yb - 2.4, z, 4.2, 1.35);
                    self.planter(xm - 1.15, yb - 2.95, xm - 0.05, yb - 1.85, z + 0.02, 0.45, false);
                    self.table(xm + 0.2, ya + 2.6, z + 0.03, ["SignB", "SignA"][((i / 2 + k) % 2) as usize]);
                }
                j = j1;
            }
        }
    }
    /// Court, square, pavement.
    fn yard(&mut self) {
        let (yf, d) = (self.yf, self.d);
        if let Some(c) = self.court {
            let [a, b] = self.x[c as usize];
            let l = self.y(self.jf[c as usize]) - yf;
            for q in 1..(l / 2.0) as i32 { let y = yf + q as f64 * 2.0; self.b("Stone", a - 0.5, y - 0.09, PV, b + 0.5, y + 0.09, PV + 0.06, "b") }
            let c = rnd(l / 6.0).max(1);
            for q in 0..c {
                let y = yf + l * (q as f64 + 0.5) / c as f64 - 0.4;
                self.planter(a + 0.3, y - 0.8, a + 1.9, y + 0.8, PV, 0.5, false);
                self.tree(a + 1.1, y, PV + 0.4, 5.2, 1.7);
                self.bench(a + 1.1, y + 1.3, PV, 1.6);
                self.table(b - 1.35, y + 0.8, PV, or(b - a < 4.15, "", ["SignA", "SignB"][q as usize % 2])); // no parasol where it would touch the walls
            }
        }
        if self.gr == 3 || (self.sh == 3 && self.nf == 1) { 
            for i in 0..self.n as usize - 1 { // one broad band runs on from every planted channel to the kerb
                let y = self.y(self.jf[i].max(self.jf[i + 1])) - 0.12;
                self.b("Stone", self.x[i][1] + 0.1, -d / 2.0 + 0.02, PV, self.x[i + 1][0] - 0.1, y, PV + 0.03, "b")
            }
        }
        if self.sh == 3 && self.nf == 1 {
            let most = *self.jf.iter().max().unwrap();
            for i in 0..self.n as usize {
                let jj = self.jf[i];
                if jj == 0 { continue }
                let [a, b] = self.x[i];
                let (xm, l, hw) = ((a + b) / 2.0, self.y(jj) - yf, (b - a) / 2.0);
                for j in 1..jj { let y = self.y(j); self.b("Stone", a + 0.1, y - 0.16, PV, or(i + 1 < self.n as usize, b + 0.1, self.w / 2.0 - 0.02), y + 0.16, PV + 0.028, "b") }
                if jj == most {
                    let (y, e) = (yf + (l - 1.6) * 0.42, (hw - 0.75).min(1.5));
                    self.planter(xm - e, y - e, xm + e, y + e, PV, 0.48, false);
                    self.tree(xm, y, PV + 0.4, 7.0, 2.4);
                    for (u, v) in [(-1.0, -1.0), (1.0, -0.9), (0.9, 1.0), (-1.0, 0.9)] { self.blob(xm + u * e * 0.62, y + v * e * 0.62, PV + 0.42, 0.4, 0.5, "Green2", 6, 1.0) }
                    self.bench(xm, y - e - 0.5, PV, 2.4);
                    if l > 9.0 { self.table(xm - 0.1, y + e + 2.0, PV, "SignB") }
                } else if i % 2 == 1 {
                    self.planter(xm - 0.8, yf + l * 0.5 - 0.8, xm + 0.8, yf + l * 0.5 + 0.8, PV, 0.48, false);
                    self.tree(xm, yf + l * 0.5, PV + 0.4, 4.6, 1.5);
                } else {
                    self.table(xm, yf + l * 0.36, PV, "SignA");
                    if l > 7.0 { self.table(xm + 0.3, yf + l * 0.36 + 3.1, PV, "SignA") }
                }
            }
        }
    }
    fn tell(&mut self) {
        let mut area = 0.0;
        for i in 0..self.n { for j in 0..self.mm { for k in 0..self.hh(i, j) {
            if self.solid(i, j, k) || self.gr == 2 { area += self.ws[i as usize] * self.p + if i < self.n - 1 && self.hh(i + 1, j) > k { G * self.p } else { 0.0 } }
        } } }
        self.info.area = area;
        self.info.pave = PV;
        // the widest shop's door first, then those nearest the street
        let wide = |x: f64| (0..self.n as usize).find(|i| x > self.x[*i][0] && x < self.x[*i][1]).map_or(0.0, |i| self.ws[i]);
        self.info.doors.sort_by(|a, b| ((-wide(a[0]) * 10.0).round(), a[1]).partial_cmp(&((-wide(b[0]) * 10.0).round(), b[1])).unwrap());
    }
}
