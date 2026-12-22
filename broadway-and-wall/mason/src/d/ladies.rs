//! PAINTED HOUSES, after the Painted Ladies of Alamo Square, San Francisco (1892 to 1896): timber houses in a row, each
//! with its own steep front gable on brackets, a bay window as tall as the house, a porch with turned posts, and its own
//! paint. Shape 1 is that row, shape 2 one grand house with a round turret, shape 3 a joined terrace under a mansard.
//!
//! Everything is drawn in a front's own measures (`Fr`): u along the street, o out of the wall, z up; a house facing east
//! is the same house. Houses are closed solids; windows, casings, bays and porches stand on them, so nothing can open a
//! hole when a level of detail leaves parts away.
use crate::mesh::*;
use crate::{Board, Info, Lot};
use std::f64::consts::PI;

const G1: f64 = 4.0; // the first floor, whatever happens below it
const FL: f64 = 3.1;
const PAV: f64 = 0.08; // the paving
const CUT: f64 = 1.5; // the corner a corner shop gives up for its door
const MS: f64 = 1.65; // how steep a mansard is, and how high
const MH: f64 = 2.8;
const PR: f64 = 0.85; // how far bays, gables and shops stand out
const WALL: [&str; 4] = ["WallA", "WallB", "WallC", "WallD"];
const SHIN: [&str; 4] = ["ShinA", "ShinB", "ShinC", "ShinD"];

/// Chance for one piece, seeded by where it stands: a piece that one level of detail leaves out never moves another.
struct Dice(u64);
impl Dice {
    fn at(p: V3, k: u64) -> Dice { let mut d = Dice(p.iter().fold(k, |h, v| (h ^ ((v * 50.0).round() as i64 as u64)).wrapping_mul(0x0000_0100_0000_01b3).rotate_left(23))); d.f(); d }
    fn f(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let v = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((v ^ (v >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn u(&mut self, a: f64, b: f64) -> f64 { a + (b - a) * self.f() }
    fn n(&mut self, k: usize) -> usize { ((self.f() * k as f64) as usize).min(k.max(1) - 1) }
    fn of<T: Copy>(&mut self, s: &[T]) -> T { s[self.n(s.len())] }
}
/// A front in its own measures: u along it, o out of it, z up.
#[derive(Clone, Copy)]
struct Fr { a: V2, d: V2, o: V2 }
impl Fr {
    fn new(a: V2, d: V2) -> Fr { Fr { a, d, o: [d[1], -d[0]] } }
    fn p(&self, u: f64, o: f64) -> V2 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o] }
    fn at(&self, u: f64, o: f64, z: f64) -> V3 { at(self.p(u, o), z) }
    fn out(&self, u: f64, o: f64) -> Fr { Fr { a: self.p(u, o), ..*self } }
    /// the right side (east of a south front), the left side and the back of a house u0 to u1, `dep` deep
    fn right(&self, u1: f64) -> Fr { Fr::new(self.p(u1, 0.0), [-self.o[0], -self.o[1]]) }
    fn left(&self, u0: f64, dep: f64) -> Fr { Fr::new(self.p(u0, -dep), self.o) }
    fn back(&self, u1: f64, dep: f64) -> Fr { Fr::new(self.p(u1, -dep), [-self.d[0], -self.d[1]]) }
}
fn between(p: V2, q: V2) -> (Fr, f64) { let l = (q[0] - p[0]).hypot(q[1] - p[1]).max(1e-6); (Fr::new(p, [(q[0] - p[0]) / l, (q[1] - p[1]) / l]), l) }
fn turn(p: &[V2]) -> f64 { (0..p.len()).map(|i| { let (a, b) = (p[i], p[(i + 1) % p.len()]); a[0] * b[1] - a[1] * b[0] }).sum() }
fn rnd(x: f64) -> usize { x.round().max(0.0) as usize }

/// Houses side by side along one street: `l` metres from fr.a, `dep` deep, a front garden `s` and a back garden `gar` deep.
#[derive(Clone, Copy)]
struct Row { f: Fr, l: f64, dep: f64, s: f64, gar: f64, gr: u8 }
/// One house of a row.
#[derive(Clone, Copy)]
struct Un { u0: f64, u1: f64, dep: f64, s: f64, ze: f64, zr: f64, nb: usize, i: usize, style: usize, gr: u8, fl: bool, fr: bool, low: bool }

struct B<'a> { m: &'a mut Mesh, info: Info, w: f64, d: f64, n: usize, seed: u64, hue: usize, step: usize, tones: [&'static str; 4],
    /// a big site with many houses: each is drawn with less work in it
    eco: u8 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    for s in ["Green", "Green2", "Bloom", "Leaf"] { m.soft.push(s.into()) }
    let seed = (lot.w * 20.0).round() as u64 * 7919 + (lot.d * 20.0).round() as u64 * 104729 + lot.floors as u64 * 31 + lot.shape as u64;
    let mut t = Dice::at([lot.w, lot.d, lot.floors as f64], 5);
    let (hue, step) = (t.n(4), t.of(&[1, 3, 1]));
    let mut b = B { m, info: Info::default(), w: lot.w, d: lot.d, n: lot.floors.max(1) as usize, seed, hue, step, tones: ["Roof", "PatA", "Roof2", "PatB"], eco: 0 };
    b.info.pave = PAV;
    let (x, y) = (lot.w / 2.0, lot.d / 2.0);
    b.m.quad_uv("Pave", [-x, -y, PAV], [x, -y, PAV], [x, y, PAV], [-x, y, PAV], [[-x, -y], [x, -y], [x, y], [-x, y]], [0.0; 2]);
    match lot.shape { 1 => b.row_shape(lot.ground), 2 => b.villas(lot.ground), _ => b.terraces(lot.ground) }
    b.info
}

impl<'a> B<'a> {
    /// close by, and few enough houses to draw every turned post
    fn rich(&self) -> bool { self.m.near() && self.eco < 2 }
    /// one of the two further levels of a site full of houses
    fn lean(&self) -> bool { !self.m.near() && self.eco > 1 }
    fn dice(&self, p: V3) -> Dice { Dice::at(p, self.seed) }
    // ================================================================ pieces
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, f.at((u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), at(f.d, 0.0), [-f.o[0], -f.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    /// a flat face on the wall
    #[allow(clippy::too_many_arguments)]
    fn q(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        self.m.quad_uv(mat, f.at(u0, o, z0), f.at(u1, o, z0), f.at(u1, o, z1), f.at(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [0.0; 2])
    }
    /// glass, its corners' measures kept off the bars the city's glass draws
    #[allow(clippy::too_many_arguments)]
    fn gl(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        let (a, b, c, d) = (0.14, 0.14 + (u1 - u0).min(1.24), 0.5, 0.5 + (z1 - z0).min(2.9));
        self.m.quad_uv(mat, f.at(u0, o, z0), f.at(u1, o, z0), f.at(u1, o, z1), f.at(u0, o, z1), [[a, c], [b, c], [b, d], [a, d]], [9.0, 12.0])
    }
    #[allow(clippy::too_many_arguments)]
    fn lid(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z: f64) {
        let p = [f.at(u0, o1, z), f.at(u1, o1, z), f.at(u1, o0, z), f.at(u0, o0, z)];
        self.m.quad_uv(mat, p[0], p[1], p[2], p[3], p.map(|q| [q[0], q[1]]), [0.0; 2])
    }
    /// The named faces of a box, whatever its size: front, back, left, right, top, under. For what must not leave by size.
    #[allow(clippy::too_many_arguments)]
    fn skin(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, faces: &str) {
        for c in faces.chars() {
            match c {
                'f' => self.q(f, mat, u0, u1, o1, z0, z1),
                'k' => self.m.quad(mat, f.at(u1, o0, z0), f.at(u0, o0, z0), f.at(u0, o0, z1), f.at(u1, o0, z1)),
                'l' => self.m.quad(mat, f.at(u0, o0, z0), f.at(u0, o1, z0), f.at(u0, o1, z1), f.at(u0, o0, z1)),
                'r' => self.m.quad(mat, f.at(u1, o1, z0), f.at(u1, o0, z0), f.at(u1, o0, z1), f.at(u1, o1, z1)),
                'u' => self.m.quad(mat, f.at(u0, o0, z0), f.at(u1, o0, z0), f.at(u1, o1, z0), f.at(u0, o1, z0)),
                _ => self.lid(f, mat, u0, u1, o0, o1, z1),
            }
        }
    }
    /// an outline [u, z] pulled out from o0 to o1
    fn exo(&mut self, f: &Fr, mat: &str, pts: &[V2], o0: f64, o1: f64, back: bool) {
        let mut p = pts.to_vec();
        if turn(&p) < 0.0 { p.reverse() }
        let n = p.len();
        let r: Vec<V3> = p.iter().map(|q| f.at(q[0], o1, q[1])).collect();
        self.m.poly_uv(mat, &r, &p, [0.0; 2]);
        if back { let r: Vec<V3> = p.iter().rev().map(|q| f.at(q[0], o0, q[1])).collect(); self.m.poly(mat, &r) }
        for i in 0..n { let (a, b) = (p[i], p[(i + 1) % n]); self.m.quad(mat, f.at(a[0], o0, a[1]), f.at(b[0], o0, b[1]), f.at(b[0], o1, b[1]), f.at(a[0], o1, a[1])) }
    }
    /// an outline [o, z] pulled along the wall from u0 to u1
    fn exu(&mut self, f: &Fr, mat: &str, pts: &[V2], u0: f64, u1: f64) {
        let p: Vec<V2> = pts.iter().map(|q| [-q[0], q[1]]).collect();
        self.exo(&f.right(u1), mat, &p, u0 - u1, 0.0, true)
    }
    /// a slab under the face p (counter-clockwise from above), t thick
    fn slab(&mut self, mat: &str, under: &str, p: [V3; 4], t: f64, uv: [V2; 4]) {
        self.m.quad_uv(mat, p[0], p[1], p[2], p[3], uv, [0.0; 2]);
        if self.m.l == 2 { return }
        let q = p.map(|a| [a[0], a[1], a[2] - t]);
        if self.m.near() { self.m.quad(under, q[3], q[2], q[1], q[0]) }
        for i in 0..4 { let j = (i + 1) % 4; self.m.quad(under, q[i], q[j], p[j], p[i]) }
    }
    /// rings [radius, height] turned about a point
    fn lathe(&mut self, mat: &str, c: V2, l: &[V2], n: usize, k: f64) {
        for w in l.windows(2) {
            let (a, b) = (ngon(c[0], c[1], w[0][0], n, k), ngon(c[0], c[1], w[1][0], n, k));
            for i in 0..n {
                let j = (i + 1) % n;
                if w[1][0] < 0.005 { self.m.poly(mat, &[at(a[i], w[0][1]), at(a[j], w[0][1]), at(b[i], w[1][1])]) }
                else if w[0][0] < 0.005 { self.m.poly(mat, &[at(a[i], w[0][1]), at(b[j], w[1][1]), at(b[i], w[1][1])]) }
                else { self.m.quad(mat, at(a[i], w[0][1]), at(a[j], w[0][1]), at(b[j], w[1][1]), at(b[i], w[1][1])) }
            }
        }
    }
    // ---------------------------------------------------------------- planting
    fn blob(&mut self, mat: &str, c: V3, r: f64, h: f64, k: f64) {
        let n = self.m.pick(if self.eco > 0 { 5 } else { 7 }, if self.eco > 1 { 4 } else { 5 }, 4);
        let l: &[V2] = if self.m.near() && self.eco > 1 { &[[0.55, 0.0], [1.0, 0.45], [0.0, 1.0]] } else { self.m.pick(&[[0.0, 0.0], [0.8, 0.16], [1.0, 0.45], [0.72, 0.8], [0.0, 1.0]], &[[0.55, 0.0], [1.0, 0.45], [0.0, 1.0]], &[[0.8, 0.0], [0.95, 0.5], [0.0, 1.0]]) };
        let l: Vec<V2> = l.iter().map(|q| [q[0] * r, c[2] + q[1] * h]).collect();
        self.lathe(mat, [c[0], c[1]], &l, n, k)
    }
    fn tree(&mut self, c: V2, h: f64, r: f64) {
        let mut t = self.dice(at(c, h));
        let (h, mat) = (h * t.u(0.85, 1.15), t.of(&["Leaf", "Green", "Leaf"]));
        let k = t.f();
        if self.m.mid() { let n = self.m.pick(5, 3, 3); self.lathe("Wood", c, &[[0.16, PAV], [0.1, h * 0.55]], n, k) }
        if self.m.l == 2 || self.lean() { return self.blob(mat, at(c, h * 0.3), r, h * 0.7, k) }
        self.blob(mat, at(c, h * 0.42), r * 0.86, h * 0.58, k);
        for i in 0..self.m.pick(if self.eco > 0 { 2 } else { 4 }, 2, 0) {
            let a = PI * 2.0 * (i as f64 / self.m.pick(4.0, 2.0, 1.0) + k);
            self.blob(mat, [c[0] + a.cos() * r * 0.5, c[1] + a.sin() * r * 0.5, h * (0.3 + 0.12 * ((i % 2) as f64))], r * 0.62, h * 0.42, k + i as f64 * 0.3)
        }
    }
    /// a strip of low planting between two points: clumps near, one soft bank from further off
    fn bed(&mut self, f: &Fr, u0: f64, u1: f64, o0: f64, o1: f64, z: f64, h: f64) {
        if u1 - u0 < 0.25 || o1 - o0 < 0.2 { return }
        if self.m.mid() { self.lid(f, "Soil", u0, u1, o0, o1, z + 0.02) }
        let r = ((o1 - o0).min(u1 - u0) * 0.5).min(0.42);
        let n = rnd((u1 - u0) / (r * if self.eco > 1 { 2.3 } else { 1.7 })).max(1);
        if self.m.l == 2 || self.lean() { return self.skin(f, "BedF", u0 + 0.1, u1 - 0.1, o0 + 0.05, o1 - 0.05, z, z + h * 0.8, "frt") }
        let j = if self.m.near() { 1 } else { 2 };
        for i in (0..n).step_by(j) {
            let u = u0 + (u1 - u0) * (i as f64 + 0.5 * j as f64) / n as f64;
            let mut t = self.dice(f.at(u, o0, z));
            let mat = t.of(&["Green", "Leaf", "Bloom", "Green2"]);
            let c = f.at(u.min(u1 - r), (o0 + o1) / 2.0 + t.u(-0.12, 0.12), z);
            self.blob(mat, c, r * t.u(0.85, 1.2) * if j > 1 { 1.5 } else { 1.0 }, h * t.u(0.6, 1.2), t.f())
        }
    }
    // ---------------------------------------------------------------- fences and rails
    /// a rail with turned balusters from p to q; from further off a pale panel
    fn rail(&mut self, p: V2, q: V2, z: f64, h: f64) {
        let (f, l) = between(p, q);
        if l < 0.15 { return }
        if self.m.near() && self.eco > 1 { return self.bars(&f, l, z + 0.06, z + h) }
        if !self.m.near() { self.skin(&f, "Rail", 0.0, l, 0.0, 0.0, z, z + h, "fk"); if self.m.mid() { self.skin(&f, "Trim", 0.0, l, -0.06, 0.06, z + h - 0.02, z + h, "t") } return }
        self.bx(&f, "Trim", 0.0, l, -0.06, 0.06, z + h - 0.09, z + h, "");
        self.bx(&f, "Trim", 0.0, l, -0.04, 0.04, z + 0.06, z + 0.13, "");
        let n = rnd(l / if self.eco > 0 { 0.3 } else { 0.17 }).max(1);
        for i in 0..n { let u = l * (i as f64 + 0.5) / n as f64; self.bx(&f, "Trim", u - 0.03, u + 0.03, -0.03, 0.03, z + 0.13, z + h - 0.09, "bt") }
    }
    /// a rail or a fence on a site full of houses: flat bars under a flat top
    fn bars(&mut self, f: &Fr, l: f64, z0: f64, z1: f64) {
        self.skin(f, "Trim", 0.0, l, -0.05, 0.05, z1 - 0.1, z1, "fkt");
        let n = rnd(l / 0.3).max(1);
        for i in 0..n { let u = l * (i as f64 + 0.5) / n as f64; self.skin(f, "Trim", u - 0.08, u + 0.08, 0.0, 0.0, z0, z1 - 0.1, "fk") }
    }
    /// white pickets with a post every two metres
    fn pickets(&mut self, p: V2, q: V2) {
        let (f, l) = between(p, q);
        if l < 0.2 { return }
        let (z, h) = (PAV, 0.88);
        if self.m.near() && self.eco > 1 { return self.bars(&f, l, z + 0.05, z + h) }
        if !self.m.near() { return self.skin(&f, "Rail", 0.0, l, 0.0, 0.0, z, z + h, "fk") }
        for r in [0.22, 0.62] { self.bx(&f, "Trim", 0.0, l, -0.05, -0.015, z + r, z + r + 0.08, "b") }
        let n = rnd(l / if self.eco > 0 { 0.28 } else { 0.19 }).max(1);
        for i in 0..n {
            let u = l * (i as f64 + 0.5) / n as f64;
            let k = [[u - 0.05, z + 0.05], [u + 0.05, z + 0.05], [u + 0.05, z + h - 0.1], [u, z + h], [u - 0.05, z + h - 0.1]];
            let (a, b): (Vec<V3>, Vec<V3>) = (k.iter().map(|k| f.at(k[0], 0.0, k[1])).collect(), k.iter().rev().map(|k| f.at(k[0], 0.0, k[1])).collect());
            self.m.poly("Trim", &a); self.m.poly("Trim", &b)
        }
        let n = rnd(l / 2.2).max(1);
        for i in 0..=n { let u = l * i as f64 / n as f64; self.bx(&f, "Trim", u - 0.07, u + 0.07, -0.07, 0.07, z, z + h + 0.12, "b") }
    }
    /// a boarded garden fence
    fn boards(&mut self, p: V2, q: V2, h: f64) {
        let (f, l) = between(p, q);
        if l < 0.3 { return }
        self.skin(&f, "Fence", 0.0, l, -0.03, 0.03, PAV, h, if self.m.mid() { "fklrt" } else { "fkt" });
        if !self.rich() { return }
        self.bx(&f, "Fence", 0.0, l, -0.07, 0.07, h, h + 0.06, "");
        let n = rnd(l / 2.4).max(1);
        for i in 0..=n { let u = l * i as f64 / n as f64; self.bx(&f, "Fence", u - 0.07, u + 0.07, -0.08, 0.08, PAV, h + 0.12, "b") }
    }
    /// a turned post
    fn post(&mut self, f: &Fr, u: f64, o: f64, z0: f64, z1: f64) {
        match if self.eco > 1 && self.m.near() { 1 } else { self.m.l } {
            0 => {
                let c = f.p(u, o);
                self.bx(f, "Trim", u - 0.1, u + 0.1, o - 0.1, o + 0.1, z0, z0 + 0.75, "b");
                self.bx(f, "Trim", u - 0.1, u + 0.1, o - 0.1, o + 0.1, z1 - 0.45, z1, "t");
                let (a, b) = (z0 + 0.75, z1 - 0.45);
                self.lathe("Trim", c, &[[0.1, a], [0.055, a + 0.08], [0.09, a + (b - a) * 0.4], [0.055, b - 0.08], [0.1, b]], 6, 0.0)
            }
            1 => self.skin(f, "Trim", u - 0.1, u + 0.1, o - 0.1, o + 0.1, z0, z1, "flrk"),
            _ => self.q(f, "Trim", u - 0.12, u + 0.12, o, z0, z1),
        }
    }
    // ---------------------------------------------------------------- windows and doors
    /// A sash window with its casing on the wall. head: 0 plain, 1 a moulded hood, 2 a small pediment
    #[allow(clippy::too_many_arguments)]
    fn win(&mut self, f: &Fr, uc: f64, z0: f64, w: f64, h: f64, head: u8) {
        let (a, b, z1, c) = (uc - w / 2.0, uc + w / 2.0, z0 + h, (w * 0.13).min(0.15));
        let mut t = self.dice(f.at(uc, 0.0, z0));
        let blind = if t.f() < 0.4 { h * t.u(0.2, 0.5) } else { 0.0 };
        let top = z1 + if head > 0 { 0.26 } else { c };
        // (one pane in the mean colour of glass, casing and the sunlit tops of sill and hood; the narrow sides of a bay lie
        // closer, so that none looks round its corner)
        if self.m.l == 2 { return self.q(f, "WinF", a - c, b + c, if w < 0.6 { 0.04 } else { 0.06 }, z0 - 0.16, top) }
        if !self.m.near() {
            self.q(f, "Trim", a - c - 0.03, b + c + 0.03, 0.04, z0 - 0.16, top);
            self.gl(f, "Glass", a, b, 0.08, z0, z1);
            self.lid(f, "Trim", a - c, b + c, 0.0, 0.25, z0);
            self.lid(f, "Trim", a - c, b + c, 0.0, if head > 0 { 0.32 } else { 0.2 }, top);
            if self.lean() { if blind > 0.0 { self.q(f, "Blind", a, b, 0.10, z1 - blind, z1) } } else { self.q(f, "Trim", a, b, 0.11, z0 + h * 0.48, z0 + h * 0.48 + 0.08); if blind > 0.0 { self.q(f, "Blind", a, b, 0.10, z1 - blind, z1) } }
            return;
        }
        if self.eco > 1 {
            self.q(f, "Trim", a - c, b + c, 0.02, z0, z1);
            self.gl(f, "Glass", a, b, 0.05, z0, z1);
            if blind > 0.0 { self.q(f, "Blind", a, b, 0.07, z1 - blind, z1) }
            self.skin(f, "Trim", a - c - 0.05, b + c + 0.05, 0.0, 0.2, z0 - 0.13, z0, "ftu");
            self.skin(f, "Trim", a - c - 0.05, b + c + 0.05, 0.0, if head > 0 { 0.24 } else { 0.15 }, z1, top, "ftu");
            return self.q(f, "Trim", a, b, 0.09, z0 + h * 0.48, z0 + h * 0.48 + 0.06);
        }
        self.gl(f, "Glass", a, b, 0.03, z0, z1);
        if blind > 0.0 { self.q(f, "Blind", a, b, 0.045, z1 - blind, z1) }
        if self.eco > 0 {
            for (x, y, m) in [(a - c, a, "flr"), (b, b + c, "flr")] { self.skin(f, "Trim", x, y, 0.0, 0.14, z0, z1, m) }
            self.skin(f, "Trim", a - c - 0.05, b + c + 0.05, 0.0, 0.2, z0 - 0.13, z0, "ft");
            self.skin(f, "Trim", a - c - 0.05, b + c + 0.05, 0.0, if head > 0 { 0.24 } else { 0.15 }, z1, top, "ftu");
            return self.q(f, "Trim", a, b, 0.07, z0 + h * 0.48, z0 + h * 0.48 + 0.06);
        }
        for (x, y) in [(a - c, a), (b, b + c)] { self.bx(f, "Trim", x, y, 0.0, 0.14, z0, z1, "kbt") }
        self.bx(f, "Trim", a - c - 0.05, b + c + 0.05, 0.0, 0.2, z0 - 0.13, z0, "k");
        self.bx(f, "Trim", a - c, b + c, 0.0, if head > 0 { 0.16 } else { 0.14 }, z1, z1 + if head > 0 { 0.2 } else { c }, "k");
        if head == 1 { self.bx(f, "Trim", a - c - 0.08, b + c + 0.08, 0.0, 0.26, z1 + 0.2, z1 + 0.28, "k") }
        if head == 2 { self.exo(f, "Trim", &[[a - c - 0.1, z1 + 0.2], [b + c + 0.1, z1 + 0.2], [uc, z1 + 0.2 + w * 0.36]], 0.0, 0.2, false) }
        self.m.fine = true;
        self.bx(f, "Trim", a, b, 0.03, 0.1, z0 + h * 0.48, z0 + h * 0.48 + 0.06, "klr");
        if w > 0.95 { self.bx(f, "Trim", uc - 0.02, uc + 0.02, 0.03, 0.08, z0 + h * 0.54, z1, "kbt") }
        self.m.fine = false;
    }
    /// A panelled door with a light over it, its foot on z0
    #[allow(clippy::too_many_arguments)]
    fn door(&mut self, f: &Fr, uc: f64, z0: f64, w: f64, h: f64, mat: &str, street: bool) {
        let (a, b) = (uc - w / 2.0, uc + w / 2.0);
        if street { let p = f.p(uc, 0.0); self.info.doors.push(p) }
        if !self.m.near() {
            self.q(f, "Trim", a - 0.14, b + 0.14, 0.04, z0, z0 + h + 0.6);
            self.q(f, mat, a, b, 0.08, z0, z0 + h);
            if self.m.mid() { self.gl(f, "Glass", a, b, 0.08, z0 + h + 0.06, z0 + h + 0.44) }
            return;
        }
        self.gl(f, "Glass", a, b, 0.03, z0 + h + 0.08, z0 + h + 0.46);
        self.q(f, mat, a, b, 0.04, z0, z0 + h);
        self.bx(f, "Trim", a, b, 0.0, 0.12, z0 + h, z0 + h + 0.08, "k");
        for (x, y) in [(a - 0.14, a), (b, b + 0.14)] { self.bx(f, "Trim", x, y, 0.0, 0.16, z0, z0 + h + 0.46, "kbt") }
        self.bx(f, "Trim", a - 0.2, b + 0.2, 0.0, 0.24, z0 + h + 0.46, z0 + h + 0.6, "k");
        self.gl(f, "Glass", a + 0.18, b - 0.18, 0.055, z0 + h * 0.5, z0 + h - 0.18);
        if self.eco > 1 { return }
        self.m.fine = true;
        for (x, y) in [(a, a + 0.14), (b - 0.14, b)] { self.bx(f, mat, x, y, 0.04, 0.085, z0, z0 + h, "kbt") }
        for (x, y) in [(z0, z0 + 0.22), (z0 + h * 0.4, z0 + h * 0.5), (z0 + h - 0.16, z0 + h)] { self.bx(f, mat, a, b, 0.04, 0.08, x, y, "klr") }
        self.bx(f, "Glow", b - 0.13, b - 0.07, 0.08, 0.13, z0 + 1.0, z0 + 1.08, "k");
        self.m.fine = false;
    }
    /// the plan of a bay window between u0 and u1, grown by e
    fn ring(f: &Fr, u0: f64, u1: f64, pr: f64, k: f64, e: f64) -> [V2; 4] { [f.p(u0 - e * 1.3, 0.0), f.p(u0 + k - e * 0.45, pr + e), f.p(u1 - k + e * 0.45, pr + e), f.p(u1 + e * 1.3, 0.0)] }
    /// A band round a bay: its three faces, its top and its underside
    #[allow(clippy::too_many_arguments)]
    fn band(&mut self, r: [V2; 4], mat: &str, z0: f64, z1: f64, top: &str) {
        for i in 0..3 { let (f, l) = between(r[i], r[i + 1]); self.q(&f, mat, 0.0, l, 0.0, z0, z1) }
        if !top.is_empty() { self.m.poly(top, &r.map(|p| at(p, z1))) }
        if self.m.near() && self.eco < 2 { let mut q = r; q.reverse(); self.m.poly(mat, &q.map(|p| at(p, z0))) }
    }
    /// A canted bay window from z0 to z1 with a window on each face at every floor in `fl` ([sill, height])
    #[allow(clippy::too_many_arguments)]
    fn bay(&mut self, f: &Fr, u0: f64, u1: f64, pr: f64, z0: f64, z1: f64, fl: &[V2], wall: &str, panel: &str, cap: bool) {
        let k = (pr * 0.8).min((u1 - u0) * 0.22); // a narrow one keeps a window in its middle face
        let r = Self::ring(f, u0, u1, pr, k, 0.0);
        self.band(r, wall, z0, z1, if cap { self.tones[0] } else { "" });
        for w in fl {
            let (s, h) = (w[0], w[1]);
            for i in 0..3 {
                let (g, l) = between(r[i], r[i + 1]);
                let ww = if i == 1 { (l - 0.44).min(1.7) } else { l - 0.46 };
                if ww > 0.3 { self.win(&g, l / 2.0, s, ww, h, 0) }
                if self.m.near() && ww > 0.3 { self.bx(&g, panel, l / 2.0 - ww / 2.0, l / 2.0 + ww / 2.0, 0.0, 0.05, s - 0.72, s - 0.24, "k") }
                else if self.m.mid() && ww > 0.3 { self.q(&g, panel, 0.12, l - 0.12, 0.04, s - 0.74, s - 0.2) }
            }
            if self.rich() { for i in [1, 2] { let c = r[i]; self.lathe("Trim", c, &[[0.11, s - 0.1], [0.11, s + h + 0.12]], 6, 0.5) } }
            else if self.m.mid() { for i in [1, 2] { let g = Fr { a: r[i], ..*f }; self.skin(&g, "Trim", -0.12, 0.12, -0.12, 0.1, s - 0.1, s + h + 0.12, if i == 1 { "fl" } else { "fr" }) } }
            if !(cap && w[0] == fl[fl.len() - 1][0]) { self.band(Self::ring(f, u0, u1, pr, k, 0.1), "Trim", s + h + 0.12, s + h + 0.4, "Trim") }
        }
        if cap { self.band(Self::ring(f, u0, u1, pr, k, 0.14), "Trim", z1 - 0.14, z1 + 0.1, "Trim"); let (a, b) = (Self::ring(f, u0, u1, pr, k, 0.06), Self::ring(f, u0 + 0.5, u1 - 0.5, 0.05, 0.02, 0.0)); for i in 0..3 { self.m.quad(self.tones[0], at(a[i], z1 + 0.11), at(a[i + 1], z1 + 0.11), at(b[i + 1], z1 + 0.55), at(b[i], z1 + 0.55)) } }
    }
    // ---------------------------------------------------------------- roofs
    /// A steep roof with its ridge in the middle, running from o0 (back) to o1 (front). ov: how far its eaves stand out left and right
    #[allow(clippy::too_many_arguments)]
    fn roof(&mut self, f: &Fr, u0: f64, u1: f64, o0: f64, o1: f64, ze: f64, zr: f64, ov: V2, mat: &str) {
        let (um, s) = ((u0 + u1) / 2.0, (zr - ze) / ((u1 - u0) / 2.0));
        let (a, c, za, zc) = (u0 - ov[0], u1 + ov[1], ze - ov[0] * s, ze - ov[1] * s);
        let (la, lc) = ((um - a).hypot(zr - za), (c - um).hypot(zr - zc));
        self.slab(mat, "Trim", [f.at(a, o1, za), f.at(um, o1, zr), f.at(um, o0, zr), f.at(a, o0, za)], 0.16, [[o1, 0.0], [o1, la], [o0, la], [o0, 0.0]]);
        self.slab(mat, "Trim", [f.at(um, o1, zr), f.at(c, o1, zc), f.at(c, o0, zc), f.at(um, o0, zr)], 0.16, [[o1, lc], [o1, 0.0], [o0, 0.0], [o0, lc]]);
        let pat = if mat == "Roof" { "PatA" } else { "PatB" };
        for (e, ez, l) in [(a, za, la), (c, zc, lc)] { // two courses of slates in the other tone, on each side
            if self.m.l > 0 && l < 2.0 { continue }
            for (k, h) in if l > 3.0 { &[(0.36, 0.42), (0.66, 0.42)][..] } else { &[(0.45, 0.3)][..] } {
                let (t0, t1) = (*k, k + h / l);
                let pt = |t: f64, o: f64| f.at(e + (um - e) * t, o, ez + (zr - ez) * t + 0.03);
                let (i, j) = (o0 + 0.06, o1 - 0.06);
                if e < um { self.m.quad(pat, pt(t0, j), pt(t1, j), pt(t1, i), pt(t0, i)) } else { self.m.quad(pat, pt(t1, j), pt(t0, j), pt(t0, i), pt(t1, i)) }
            }
        }
        if self.m.mid() { self.skin(f, "Ridge", um - 0.13, um + 0.13, o0, o1, zr - 0.12, zr + 0.07, "lrtfk") }
    }
    /// raking boards along a gable, their face at o
    #[allow(clippy::too_many_arguments)]
    fn barge(&mut self, f: &Fr, u0: f64, u1: f64, o: f64, ze: f64, zr: f64, ov: V2, h: f64, mat: &str) {
        let (um, s) = ((u0 + u1) / 2.0, (zr - ze) / ((u1 - u0) / 2.0));
        for k in [-1.0, 1.0] {
            let ov = ov[(k > 0.0) as usize];
            let e = if k < 0.0 { u0 - ov } else { u1 + ov };
            let ez = ze - ov * s;
            let p = [[e, ez + 0.05], [e, ez + 0.05 - h], [um, zr + 0.05 - h], [um, zr + 0.05]];
            if self.m.l < 2 && !self.lean() { self.exo(f, mat, &p, o - 0.12, o, true) }
            else { let mut p = p.to_vec(); if turn(&p) < 0.0 { p.reverse() } let q: Vec<V3> = p.iter().map(|q| f.at(q[0], o, q[1])).collect(); self.m.poly(mat, &q); let q: Vec<V3> = p.iter().rev().map(|q| f.at(q[0], o, q[1])).collect(); self.m.poly(mat, &q) }
        }
    }
    fn finial(&mut self, c: V2, z: f64, h: f64) {
        match self.m.l {
            0 if self.eco < 2 => self.lathe("Trim", c, &[[0.1, z - 0.15], [0.05, z + h * 0.2], [0.12, z + h * 0.36], [0.05, z + h * 0.52], [0.07, z + h * 0.62], [0.0, z + h]], 6, 0.0),
            0 | 1 => self.lathe("Trim", c, &[[0.09, z - 0.1], [0.0, z + h]], 3, 0.0),
            _ => {}
        }
    }
    /// The triangle of a gable on its cornice, standing on the plane o: shingles, a window, raking boards, a finial.
    /// style 0 a pair of windows, 1 coloured panels beside one, 2 a truss over a vent, 3 a round window
    #[allow(clippy::too_many_arguments)]
    fn pediment(&mut self, f: &Fr, u0: f64, u1: f64, o: f64, ze: f64, zr: f64, ov: V2, style: usize, shin: &str, panel: &str) {
        let (um, w, h) = ((u0 + u1) / 2.0, u1 - u0, zr - ze);
        let s = h / (w / 2.0);
        self.m.poly_uv(shin, &[f.at(u0, o, ze), f.at(u1, o, ze), f.at(um, o, zr)], &[[u0, ze], [u1, ze], [um, zr]], [0.0; 2]);
        self.barge(f, u0, u1, o + 0.42, ze, zr, ov, (0.36f64).min(h * 0.2), "Trim");
        if style < 9 { self.finial(f.p(um, o + 0.36), zr, 1.1) } else { return }
        let (zw, ww) = (ze + 0.42, (w * 0.17).clamp(0.55, 0.95));
        // as tall as the slopes leave room for, a small one in the middle if a pair has none
        let fit = |half: f64, over: f64| (zr - 0.3 - half * s - over - zw).min(h * 0.36).min(1.45);
        let want = match style { 0 => fit(ww + 0.35, 0.3), 1 => fit(ww * 0.6 + 0.2, 0.3 + ww * 0.2), 2 => fit(ww * 0.6 + 0.2, 0.35), _ => fit(ww * 0.8, ww * 0.62 + 0.1) };
        let (style, wh) = if want > 0.55 { (style, want) } else { (4, fit(ww * 0.5 + 0.15, 0.2).max(0.4)) };
        if self.m.near() && self.eco == 0 { // fish scales: every second course in the other tone
            self.m.fine = true;
            let (st, n) = (0.36, ((h - 0.5) / 0.36) as usize);
            for r in (0..n).step_by(2) {
                let z = ze + 0.3 + r as f64 * st;
                let half = (zr - z - st * 0.6) / s - 0.38;
                let k = rnd(half * 2.0 / 0.3);
                for i in 0..k {
                    let u = um - half + half * 2.0 * (i as f64 + 0.5) / k as f64;
                    let e = half / k as f64;
                    let p = [[u - e, z + 0.2], [u - e, z + 0.02], [u - e * 0.45, z - 0.1], [u + e * 0.45, z - 0.1], [u + e, z + 0.02], [u + e, z + 0.2]];
                    let q: Vec<V3> = p.iter().map(|p| f.at(p[0], o + 0.02, p[1])).collect();
                    self.m.poly(panel, &q)
                }
            }
            self.m.fine = false;
        }
        let g = f.out(0.0, o);
        match style {
            0 => for k in [-1.0, 1.0] { self.win(&g, um + k * (ww * 0.5 + 0.13), zw, ww * 0.95, wh, 1) },
            1 => {
                self.win(&g, um, zw, ww * 1.15, wh, 2);
                for k in [-1.0, 1.0] { // a panel in the accent colour each side
                    let (a, b) = (um + k * (ww * 0.6 + 0.35), um + k * (w / 2.0 - 0.95));
                    if (b - a) * k > 0.35 { let t = |u: f64| ze + 0.4 + (w / 2.0 - 0.95 - (u - um).abs()) * s; let mut p = vec![[a, ze + 0.4], [b, ze + 0.4], [a, t(a).min(zw + wh)]]; if turn(&p) < 0.0 { p.reverse() } let q: Vec<V3> = p.iter().map(|q| f.at(q[0], o + 0.05, q[1])).collect(); self.m.poly("Accent", &q) }
                }
            }
            2 => {
                self.win(&g, um, zw, ww * 1.1, wh * 0.9, 1);
                let z = ze + h * 0.62; // the truss: a tie, and a post up to the ridge
                let e = (zr - z) / s;
                self.bx(f, "Trim", um - e, um + e, o + 0.24, o + 0.4, z, z + 0.2, "k"); self.bx(f, "Trim", um - 0.1, um + 0.1, o + 0.24, o + 0.4, z - 0.4, zr - 0.2, "k");
            }
            4 => self.win(&g, um, zw, ww, wh, 0),
            _ => {
                self.win(&g, um, zw, ww * 1.2, wh, 0);
                let z = zw + wh + 0.1; // a half round fan over it
                let n = self.m.pick(8, 6, 4);
                for (r, m, e) in [(ww * 0.78, "Trim", 0.05), (ww * 0.56, "Glow", 0.09)] {
                    let p: Vec<V3> = (0..=n).map(|i| { let a = PI * i as f64 / n as f64; f.at(um + a.cos() * r, o + e, z + a.sin() * r) }).collect();
                    self.m.poly(m, &p)
                }
            }
        }
    }
    /// A dormer on a slope of tangent s that starts at height ze over the line of the frame: its front `inn` behind that line.
    #[allow(clippy::too_many_arguments)]
    fn dormer(&mut self, f: &Fr, uc: f64, inn: f64, w: f64, h: f64, ze: f64, s: f64, wall: &str, roof: &str) {
        let (u0, u1, z0) = (uc - w / 2.0, uc + w / 2.0, ze + inn * s);
        let (z1, zr) = (z0 + h, z0 + h + w * 0.52);
        let hit = |z: f64| -((z - ze) / s.min(2.0));
        let p = [[u0, z0 - 0.3], [u1, z0 - 0.3], [u1, z1], [uc, zr], [u0, z1]];
        self.m.poly_uv(wall, &p.map(|q| f.at(q[0], -inn, q[1])), &p, [0.0; 2]);
        self.skin(f, wall, u0, u1, hit(z1) - 0.1, -inn, z0, z1, "lr");
        let g = f.out(0.0, 0.0);
        let (o0, o1) = (hit(zr) - 0.2, -inn + 0.28);
        self.roof(&g, u0, u1, o0, o1, z1, zr, [0.2, 0.2], roof);
        if self.m.mid() || self.eco < 2 { self.barge(&g, u0, u1, o1 + 0.03, z1, zr, [0.2; 2], 0.24, "Trim") }
        self.win(&g.out(0.0, -inn), uc, z0 + 0.32, w - 0.5, h - 0.45, 0);
    }
    fn chimney(&mut self, c: V2, f: &Fr, z0: f64, z1: f64, w: f64) {
        let g = Fr { a: c, ..*f };
        let (a, b) = (w / 2.0, 0.34);
        self.bx(&g, "Brick", -a, a, -b, b, z0, z1, "bt");
        if self.m.mid() {
            self.bx(&g, "Brick", -a - 0.09, a + 0.09, -b - 0.09, b + 0.09, z1 - 0.5, z1 - 0.18, "");
            self.bx(&g, "Stone", -a - 0.05, a + 0.05, -b - 0.05, b + 0.05, z1, z1 + 0.12, "b");
        }
        if self.m.l == 2 { self.lid(&g, "Stone", -a, a, -b, b, z1) }
        if self.rich() { for k in [-1.0, 1.0] { self.lathe("Pot", g.p(k * a * 0.5, 0.0), &[[0.13, z1 + 0.1], [0.1, z1 + 0.5], [0.13, z1 + 0.55], [0.05, z1 + 0.56]], 6, 0.0) } }
    }
    /// A row of curled brackets under a cornice, from u0 to u1
    #[allow(clippy::too_many_arguments)]
    fn brackets(&mut self, f: &Fr, u: &[f64], o: f64, z: f64, h: f64) {
        if self.m.l == 2 { return }
        for u in u.iter().step_by(if self.lean() { 2 } else { 1 }) {
            if self.m.near() && self.eco < 2 { self.exu(f, "Trim", &[[0.0, z], [0.0, z - h], [0.14, z - h], [o * 0.45, z - h * 0.45], [o, z - 0.16], [o, z]], u - 0.07, u + 0.07) }
            else { self.exu(f, "Trim", &[[0.0, z], [0.0, z - h], [o, z]], u - 0.09, u + 0.09) }
        }
    }
    /// Steps down from z to the paving, `n` risers, starting at o and going out; cheeks beside them
    #[allow(clippy::too_many_arguments)]
    fn steps(&mut self, f: &Fr, u0: f64, u1: f64, o: f64, z: f64, run: f64, cheek: &str) {
        let n = rnd((z - PAV) / 0.165).max(2);
        if self.m.l == 2 { let a = f.at(u0, o + run, PAV); let b = f.at(u1, o + run, PAV); self.m.quad("Step", a, b, f.at(u1, o, z), f.at(u0, o, z)) }
        else { for i in 0..n { let zt = PAV + (z - PAV) * (n - i) as f64 / (n + 1) as f64; let (a, b) = (o + run * i as f64 / n as f64, o + run * (i + 1) as f64 / n as f64); self.skin(f, "Step", u0, u1, a, b, PAV, zt, "f"); self.lid(f, "Step", u0, u1, a, b, zt) } }
        if self.m.l == 2 && self.eco > 0 { return }
        for (a, b) in [(u0 - 0.2, u0), (u1, u1 + 0.2)] {
            self.exu(f, cheek, &[[o, PAV], [o + run + 0.06, PAV], [o + run + 0.06, PAV + 0.42], [o, z + 0.36]], a, b);
            if self.rich() { let c = (a + b) / 2.0; self.bx(f, "Trim", c - 0.13, c + 0.13, o + run - 0.18, o + run + 0.08, PAV, PAV + 1.0, "b"); let p = f.p(c, o + run - 0.05); self.lathe("Trim", p, &[[0.05, PAV + 1.0], [0.13, PAV + 1.13], [0.0, PAV + 1.27]], 6, 0.0) }
        }
    }

    // ================================================================ shape 1: the row
    fn row_shape(&mut self, gr: u8) {
        let rows = self.rows(gr);
        let n: f64 = rows.iter().map(|r| (r.l / self.module()).round().max(2.0)).sum();
        self.eco = (n * (self.n + 1) as f64 > 28.0) as u8 + (n * (self.n + 1) as f64 > 42.0) as u8;
        for (i, r) in rows.iter().enumerate() { self.row(r, i) }
    }
    /// Which streets have houses: the south always, then the east, the north and the west as far as there is room, each
    /// row starting behind the gardens of the one before.
    fn rows(&self, gr: u8) -> Vec<Row> {
        let (x, y, e) = (self.w / 2.0, self.d / 2.0, 0.35);
        let set = |l: f64, gr: u8| match gr { 1 => if l < 12.0 { 2.5 } else { 3.0 }, 2 => 2.35, _ => if l < 12.0 { 3.0 } else { 4.6 } };
        let s = set(self.d, gr);
        let most = if self.n > 3 { 14.0 } else { 12.5 };
        let dep = cl(self.d * 0.5, 5.4, most).min(self.d - s - 0.5);
        let mut out = vec![Row { f: Fr::new([-x + e, -y + s], [1.0, 0.0]), l: self.w - 2.0 * e, dep, s, gar: self.d - s - dep, gr }];
        let gap = 4.2;
        let ys = -y + s + dep + gap;
        let le = y - e - ys;
        if le < 8.6 { return out }
        out[0].gar = gap - 0.3;
        let se = set(self.w, gr);
        let de = cl(self.w - se - 4.5, 5.4, 12.0).min(self.w - se - 0.5);
        out.push(Row { f: Fr::new([x - se, ys], [0.0, 1.0]), l: le, dep: de, s: se, gar: self.w - se - de, gr });
        let rest = self.w - se - de;
        if rest < 15.5 || le < 14.5 { return out }
        out[1].gar = gap;
        let (ln, dn) = (rest - gap - e, cl(le * 0.5, 7.5, 11.0));
        let gn = le + e - 3.0 - dn;
        out.push(Row { f: Fr::new([-x + e + ln, y - 3.0], [-1.0, 0.0]), l: ln, dep: dn, s: 3.0, gar: gn, gr: 1 });
        if gn < 15.0 { return out }
        out[2].gar = gap;
        let lw = gn - gap;
        let dw = cl(ln * 0.45, 7.5, 11.0);
        out.push(Row { f: Fr::new([-x + 3.0, y - 3.0 - dn - gap], [0.0, -1.0]), l: lw, dep: dw, s: 3.0, gar: rest - gap - 3.0 - dw, gr: 1 });
        out
    }
    /// How wide a house of a row is: narrow on the usual small lot, so that there are three gables on 13 m, wider under more
    /// floors and on a big site
    fn module(&self) -> f64 {
        let a = self.w * self.d;
        if self.n > 3 { if a > 1200.0 { 6.8 } else { 5.8 } } else if a > 1200.0 { 6.4 } else if a > 700.0 { 5.4 } else { 4.6 }
    }
    fn row(&mut self, r: &Row, ri: usize) {
        let n = rnd(r.l / self.module()).max(2);
        let w = r.l / n as f64;
        let nb = if self.n > 3 { self.n - 1 } else { self.n };
        let mut t = self.dice([ri as f64, 1.0, 0.0]);
        let st = t.n(4);
        for k in 0..n {
            let (u0, u1) = (k as f64 * w, (k + 1) as f64 * w);
            let up = t.of(&[0.0, 0.1, 0.3, 0.55]);
            let ze = G1 + (nb - 1) as f64 * FL + up;
            let u = Un { u0, u1, dep: r.dep, s: r.s, ze, zr: ze + w / 2.0 * (1.74 - w * 0.06).clamp(1.15, 1.48), nb, i: (self.hue + k * self.step) % 4, style: (st + k * 3) % 4, gr: r.gr, fl: k == 0, fr: k + 1 == n, low: r.dep > 8.0 && nb > 1 && (k + st) % 2 == 0 };
            let back = if k + 1 == n && r.gr > 1 { 0.0 } else { t.of(&[0.0, 0.35, 0.0, 0.2]) };
            let dice = self.dice([ri as f64, k as f64, 9.0]);
            self.house(&r.f, back, &u, r.gar, dice);
        }
        if r.gr == 3 { self.verandah(&r.f, 0.0, r.l, r.s, n * 2) }
        self.info.area += r.l * r.dep * self.n as f64 * 0.94;
    }
    fn house(&mut self, f0: &Fr, back: f64, h: &Un, gar: f64, mut t: Dice) {
        let f = f0.out(0.0, -back);
        let (u0, u1, w) = (h.u0, h.u1, h.u1 - h.u0);
        let (dep, s, ze, zr, nb) = (h.dep - back, h.s + back, h.ze, h.zr, h.nb);
        let (wall, shin) = (WALL[h.i], SHIN[h.i]);
        let zf = if h.gr == 1 { if s < 2.95 { 0.62 } else { 0.8 } } else { 0.14 };
        let sl = (zr - ze) / (w / 2.0);
        // the body; some houses are a storey lower at the back, with a deck up there
        let ring = |a: f64, b: f64| [f.p(u0, -a), f.p(u1, -a), f.p(u1, -b), f.p(u0, -b)];
        let base = 0.62;
        let (full, dep) = (dep, if h.low { dep * 0.66 } else { dep });
        if h.gr == 2 && h.fr {
            let c = CUT - PR + 0.25;
            let r = [f.p(u0, 0.0), f.p(u1 - c, 0.0), f.p(u1, -c), f.p(u1, -full), f.p(u0, -full)];
            self.m.prism(wall, &r, 0.0, G1, None, None);
            self.m.prism(wall, &ring(0.0, dep), G1, ze, None, None);
        } else {
            self.m.prism("Brick", &ring(0.0, full), 0.0, base, None, None);
            self.m.prism(wall, &ring(0.0, dep), base, ze, None, None);
        }
        if h.low { let z = G1 + (nb as f64 - 2.0) * FL; let r = ring(dep, full); self.m.prism(wall, &r, if h.gr == 2 && h.fr { G1 } else { base }, z, Some("Wood"), None); self.terrace(&f, u0, u1, dep, full, z, wall) }
        // its roof, the gable in front on brackets, a plain one behind
        let (ol, or) = (if h.fl { 0.3 } else { 0.0 }, if h.fr { 0.3 } else { 0.0 });
        let rmat = if (h.i + self.hue) % 2 == 0 { "Roof" } else { "Roof2" };
        self.roof(&f, u0, u1, -dep - 0.35, PR + 0.4, ze, zr, [ol, or], rmat);
        self.pediment(&f, u0, u1, PR, ze, zr, [ol, or], h.style, shin, wall);
        self.skin(&f, "Trim", u0 + 0.13, u1 - 0.13, 0.0, PR + 0.3, ze - 0.08, ze + 0.14, "flrtu"); // (its ends stay under the slopes)
        self.skin(&f, shin, u0 + 0.01, u1 - 0.01, 0.0, PR + 0.06, ze - 0.42, ze - 0.08, "flru");
        let b = f.back(u1, dep);
        let um = (u0 + u1) / 2.0;
        self.m.poly_uv(wall, &[b.at(0.0, 0.0, ze), b.at(w, 0.0, ze), b.at(w / 2.0, 0.0, zr)], &[[0.0, ze], [w, ze], [w / 2.0, zr]], [0.0; 2]);
        self.barge(&b, 0.0, w, 0.38, ze, zr, [or, ol], 0.3, "Trim");
        self.win(&b, w / 2.0, ze + 0.35, (w * 0.2).min(0.95), (zr - ze) * 0.4, 0);
        self.skin(&b, "Trim", 0.0, w, 0.0, 0.08, ze - 0.3, ze - 0.02, "f");
        // the bay on the right, a balcony or a window over the porch on the left
        let bw = (w * 0.48).clamp(2.0, 3.0);
        let (b0, b1) = (u1 - bw - if h.fr { 0.12 } else { 0.18 }, u1 - if h.fr { 0.12 } else { 0.18 });
        let fl: Vec<V2> = (if h.gr == 1 { 0 } else { 1 }..nb).map(|k| if k == 0 { [zf + 0.85, 1.85] } else { [G1 + (k - 1) as f64 * FL + 0.75, 1.75] }).collect();
        self.bay(&f, b0, b1, PR, if h.gr == 1 { 0.0 } else { G1 - 0.05 }, ze - 0.42, &fl, wall, shin, false);
        let (p0, p1) = (u0 + 0.12, b0 - 0.12);
        let pc = (p0 + p1) / 2.0;
        for k in 1..nb {
            let z = G1 + (k - 1) as f64 * FL;
            if k == 1 && h.gr == 1 { self.door(&f, pc, z, 0.85, 1.95, "Blind", false) } else { self.win(&f, pc, z + 0.75, (w * 0.18).clamp(0.7, 1.05), 1.75, 1) }
        }
        // under the gable: brackets, and the fretted board between the corner and the bay
        self.brackets(&f, &[u0 + 0.12, b0 - 0.1], PR - 0.04, ze - 0.42, 0.95);
        if self.rich() {
            let k = rnd((p1 - p0) / if self.eco > 0 { 0.36 } else { 0.2 });
            for i in 0..k { let u = p0 + (p1 - p0) * (i as f64 + 0.5) / k as f64; self.bx(&f, "Trim", u - 0.05, u + 0.05, PR - 0.1, PR - 0.02, ze - 0.7, ze - 0.42, "t") }
            self.bx(&f, "Trim", p0, p1, PR - 0.11, PR - 0.01, ze - 0.78, ze - 0.7, "");
        } else if self.m.mid() { self.skin(&f, "Trim", p0, p1, PR - 0.1, PR - 0.04, ze - 0.72, ze - 0.42, "fk") }
        match h.gr {
            1 => { self.porch(&f, p0, p1, zf, s, h.i, false); self.front_garden(&f, h, pc, (p1 - p0 - 0.5).min(1.35), s) }
            2 => self.shop(&f, [u0, u1], PR, h.fr, full, s, h.i, &mut t),
            _ => self.door(&f, pc, zf, 1.0, 2.15, if h.i % 2 == 0 { "Door" } else { "Door2" }, false),
        }
        // sides
        if h.fr { let g = f.right(u1); self.flank(&g, full, dep, h, zf, true, sl) }
        if h.fl { let g = f.left(u0, full); self.flank(&g, full, dep, h, zf, false, sl) }
        // on the roof: a dormer to the east, another or a skylight to the west, a stack on the party line, a deck behind
        let side = (dep * t.u(0.42, 0.55)).max(2.4);
        if !(h.fr) && dep > 6.0 { let g = f.right(u1); self.dormer(&g, side, w * 0.15, 1.7, 1.25, ze, sl, shin, rmat) }
        if dep > 6.5 { let g = f.left(u0, dep); let c = dep * t.u(0.38, 0.62); if t.f() < 0.5 || w < 4.6 { self.skylight(&g, c, ze, sl, w) } else { self.dormer(&g, c, w * 0.15, 1.7, 1.25, ze, sl, shin, rmat) } }
        let (cu, co) = (if h.fr { um } else { u1 }, -dep * if h.fr { t.u(0.55, 0.58) } else { t.u(0.66, 0.8) });
        self.chimney(f.p(cu, co), &f.right(0.0), ze - 0.3, zr + 0.75, 1.0);
        if !h.fr && self.m.mid() { self.skin(&f, "Metal", u1 - 0.16, u1 + 0.16, -dep - 0.3, PR + 0.3, ze - 0.2, ze + 0.2, "tfk") }
        if !h.low && dep > 9.0 && t.f() < 0.35 { self.deck(&f, um, -dep + 1.75, zr, shin) }
        let b = f.back(u1, full);
        if h.low { let k = nb - 1; let c = f.back(u1, dep); let z = G1 + (k as f64 - 1.0) * FL; self.door(&c, w * 0.7, z + 0.02, 0.95, 2.05, "Blind", false); self.win(&c, w * 0.28, z + 0.75, (w * 0.2).min(1.05), 1.7, 0) }
        self.rear(&b, w, h, gar, &mut t);
    }
    /// the deck on the lower back part of a house
    #[allow(clippy::too_many_arguments)]
    fn terrace(&mut self, f: &Fr, u0: f64, u1: f64, a: f64, b: f64, z: f64, wall: &str) {
        let c = [f.p(u1 - 0.06, -a), f.p(u1 - 0.06, 0.06 - b), f.p(u0 + 0.06, 0.06 - b), f.p(u0 + 0.06, -a)];
        for i in 0..3 {
            let (g, l) = between(c[i + 1], c[i]);
            self.skin(&g, wall, 0.0, l, -0.06, 0.06, z, z + 0.3, "fkt");
            self.rail(c[i], c[i + 1], z + 0.3, 0.72);
        }
        let g = f.back(u1, b);
        self.skin(&g, "Trim", 0.0, u1 - u0, 0.0, 0.16, z - 0.3, z - 0.02, "ftu");
        let mut t = self.dice(f.at(u0, -b, z));
        let (l, w) = (b - a, u1 - u0);
        if t.f() < 0.5 { // a pergola at the end
            let (p, q) = (if t.f() < 0.5 { 0.35 } else { w * 0.45 }, w * 0.5);
            if self.m.mid() { for x in [p, p + q] { for y in [-0.35, -0.35 - l * 0.55] { self.skin(&g, "Trim", x - 0.07, x + 0.07, y - 0.07, y + 0.07, z, z + 2.3, "flrk") } } }
            let k = self.m.pick(7, 4, 0);
            for i in 0..k { let x = p - 0.2 + (q + 0.4) * i as f64 / (k - 1) as f64; let e = self.m.pick(0.05, 0.11, 0.0); self.skin(&g, "Trim", x - e, x + e, -0.6 - l * 0.55, -0.1, z + 2.3, z + 2.45, "flrkt") }
            if self.m.l == 2 { self.skin(&g, "Rail", p, p + q, -0.6 - l * 0.55, -0.1, z + 2.2, z + 2.4, "flrkt") }
        } else { self.table(g.p(w * 0.4, -l * 0.5), z, true, None) }
        self.bed(&g, w * 0.1, w * 0.9, -0.62, -0.14, z, 0.55);
    }
    /// a round table with chairs, under a parasol or not
    fn table(&mut self, c: V2, z: f64, shade: bool, along: Option<&Fr>) {
        let mut t = self.dice(at(c, z));
        let k = t.f();
        if self.m.near() {
            self.lathe("Trim", c, &[[0.05, z], [0.05, z + 0.7], [0.4, z + 0.7], [0.4, z + 0.75], [0.0, z + 0.76]], 8, k);
            let (n, k) = match along { Some(f) => (2, f.d[1].atan2(f.d[0]) / (2.0 * PI)), None => (3, k) };
            for i in 0..n {
                let a = PI * 2.0 * (i as f64 / n as f64 + k);
                let g = Fr::new([c[0] + a.cos() * 0.72, c[1] + a.sin() * 0.72], [-a.sin(), a.cos()]);
                self.bx(&g, "Wood", -0.2, 0.2, -0.2, 0.2, z + 0.4, z + 0.46, "");
                self.bx(&g, "Wood", -0.2, 0.2, 0.16, 0.2, z + 0.46, z + 0.92, "");
                for (x, y) in [(-0.17, -0.17), (0.17, -0.17), (-0.17, 0.17), (0.17, 0.17)] {
                    if self.eco > 1 && x * y > 0.0 { continue } self.bx(&g, "Wood", x - 0.02, x + 0.02, y - 0.02, y + 0.02, z, z + 0.4, "bt") }
            }
        } else if self.m.mid() { self.lathe("Trim", c, &[[0.45, z + 0.3], [0.0, z + 0.76]], 5, k) }
        if shade {
            let m = t.of(&["Cloth", "Awn", "Cloth", "Awn2"]);
            if self.m.near() { self.lathe("Trim", c, &[[0.03, z + 0.7], [0.03, z + 2.4]], 4, 0.0) }
            let n = self.m.pick(8, 6, 4);
            self.lathe(m, c, &[[1.15, z + 2.1], [0.0, z + 2.6]], n, k);
            if self.m.near() { self.lathe(m, c, &[[0.0, z + 2.55], [1.15, z + 2.09]], n, k) }
        }
    }
    fn skylight(&mut self, g: &Fr, c: f64, ze: f64, s: f64, w: f64) {
        if self.m.l == 2 { return }
        let p = |u: f64, k: f64, up: f64| g.at(u, -k, ze + k * s + up);
        let (a, b) = (w * 0.17, w * 0.32);
        for (m, e, up) in [("Trim", 0.1, 0.07), ("Glass", 0.0, 0.11)] { let (x, y, z, t) = (p(c - 0.45 - e, a - e * 0.6, up), p(c + 0.45 + e, a - e * 0.6, up), p(c + 0.45 + e, b + e * 0.6, up), p(c - 0.45 - e, b + e * 0.6, up)); self.m.quad_uv(m, x, y, z, t, [[0.14, 0.5], [1.1, 0.5], [1.1, 1.7], [0.14, 1.7]], [9.0, 12.0]) }
    }
    /// a small roof deck astride the ridge
    fn deck(&mut self, f: &Fr, u: f64, o: f64, zr: f64, mat: &str) {
        let z = zr - 0.25;
        let (a, b) = (1.25, 1.35);
        self.skin(f, mat, u - a, u + a, o - b, o + b, z - 1.8, z - 0.16, "flrk");
        self.skin(f, "Trim", u - a - 0.06, u + a + 0.06, o - b - 0.06, o + b + 0.06, z - 0.16, z, "flrktu");
        self.lid(f, "Wood", u - a, u + a, o - b, o + b, z + 0.02);
        let c = [f.p(u - a, o + b), f.p(u + a, o + b), f.p(u + a, o - b), f.p(u - a, o - b)];
        for i in 0..4 { self.rail(c[i], c[(i + 1) % 4], z, 0.9) }
        if self.m.near() { for p in c { let g = Fr { a: p, ..*f }; self.bx(&g, "Trim", -0.09, 0.09, -0.09, 0.09, z, z + 1.05, "b") } self.bx(f, "Wood", u - 0.9, u - 0.35, o - 0.9, o + 0.5, z + 0.2, z + 0.42, ""); }
        if self.m.mid() { let c = f.at(u + 0.8, o - 0.8, z); self.blob("Green", c, 0.42, 0.8, 0.2) }
    }
    /// A side wall that stands free. rich: the one the street corner shows, with a bay under a cross gable
    fn flank(&mut self, g: &Fr, full: f64, dep: f64, h: &Un, zf: f64, rich: bool, sl: f64) {
        let wall = WALL[h.i];
        let w = h.u1 - h.u0;
        let z = |k: usize| if k == 0 { zf.max(0.5) + 0.85 } else { G1 + (k - 1) as f64 * FL + 0.75 };
        let far = if rich { 0.0 } else { full - dep }; // (the left side counts from the back)
        let mid = far + if rich { dep * if h.low { 0.55 } else { 0.46 } } else { dep * 0.52 };
        let rmat = if (h.i + self.hue) % 2 == 0 { "Roof" } else { "Roof2" };
        self.skin(g, "Trim", 0.0, full, 0.0, 0.1, G1 - 0.3, G1 - 0.05, "ft");
        self.skin(g, "Trim", far, far + dep, 0.0, 0.12, h.ze - 0.62, h.ze - 0.2 - 0.12 * sl, "ft");
        if self.m.near() { for (u, inner) in [(far + 0.09, !rich), (far + dep - 0.09, rich)] { let z = if h.low && inner { h.ze - FL * 0.93 } else if h.gr == 2 { PAV } else { 0.62 }; self.bx(g, "Trim", u - 0.09, u + 0.09, 0.0, 0.07, z, h.ze - 0.62, "kbt") } }
        let mut gone: Option<V2> = None;
        if rich && dep > 6.5 {
            let (b, k0) = (2.6, if h.gr == 1 { 0 } else { 1 });
            let fl: Vec<V2> = (k0..h.nb).map(|k| [z(k), 1.75]).collect();
            self.bay(g, mid - b / 2.0, mid + b / 2.0, 0.7, if k0 == 0 { 0.0 } else { G1 - 0.05 }, h.ze - 0.05, &fl, wall, SHIN[h.i], false);
            // the cross gable over it
            let gw = 3.3f64.min(w * 0.62);
            let zr = h.ze + gw / 2.0 * 1.25;
            let f = g.out(mid - gw / 2.0, 0.0);
            self.skin(&f, "Trim", 0.13, gw - 0.13, -0.6, 0.98, h.ze - 0.1, h.ze + 0.12, "flrtu");
            self.pediment(&f, 0.0, gw, 0.72, h.ze, zr, [0.0; 2], 1, SHIN[h.i], wall);
            self.roof(&f, 0.0, gw, -(zr - h.ze) / sl - 0.2, 0.72 + 0.4, h.ze, zr, [0.0, 0.0], rmat);
            gone = Some([mid - b / 2.0 - 0.2, mid + b / 2.0 + 0.2]);
        } else { self.dormer(g, mid, w * 0.15, 1.7, 1.25, h.ze, sl, SHIN[h.i], rmat) }
        let n = rnd(full / 2.9).max(2);
        for i in 0..n {
            let u = full * (i as f64 + 0.5) / n as f64;
            if gone.is_some_and(|q| u > q[0] - 0.55 && u < q[1] + 0.55) { continue }
            for k in 0..h.nb { if h.low && k + 1 == h.nb && (u < far + 0.6 || u > far + dep - 0.6) { continue } if k == 0 && h.gr == 2 && rich && u < 5.0 { continue } self.win(g, u, z(k), 0.9, 1.7, 1) }
        }
    }
    /// what stands behind a house: a kitchen wing, a back porch, the garden with its shed and tree
    fn rear(&mut self, b: &Fr, w: f64, h: &Un, gar: f64, t: &mut Dice) {
        let wall = WALL[h.i];
        let ell = if gar > 6.5 { t.u(2.4, 3.4) } else if gar > 3.6 { 1.5 } else { 0.0 };
        let ew = w * 0.5;
        for k in 0..h.nb - h.low as usize {
            let z = if k == 0 { 1.45 } else { G1 + (k - 1) as f64 * FL + 0.75 };
            for (j, u) in [w * 0.25, w * 0.74].into_iter().enumerate() { if k == 0 && (j == 0 && ell > 0.0 || j == 1) { continue } self.win(b, u, z, (w * 0.2).min(1.05), 1.7, 0) }
        }
        self.door(b, w * 0.74, 0.62, 0.95, 2.1, "Door", false);
        self.skin(b, "Step", w * 0.74 - 0.7, w * 0.74 + 0.7, 0.0, 0.95, PAV, 0.6, "flrt");
        if self.m.mid() { self.skin(b, "Step", w * 0.74 - 0.7, w * 0.74 + 0.7, 0.95, 1.3, PAV, 0.34, "flrt") }
        if ell > 0.0 {
            let (z0, z1) = (3.0, 3.75);
            let r = [b.p(0.12, 0.0), b.p(0.12, ell), b.p(ew, ell), b.p(ew, 0.0)];
            let _ = r;
            self.skin(b, wall, 0.12, ew, 0.0, ell, 0.0, z0, "flr");
            self.exu(b, wall, &[[0.0, z0], [ell, z0], [0.0, z1 - 0.05]], 0.12, ew);
            let e = 0.2;
            let s = (z1 - z0) / ell;
            self.slab("Roof2", "Trim", [b.at(0.12 - 0.06, ell + e, z0 - e * s + 0.05), b.at(ew + 0.12, ell + e, z0 - e * s + 0.05), b.at(ew + 0.12, 0.0, z1 + 0.05), b.at(0.06, 0.0, z1 + 0.05)], 0.12, [[0.0, 0.0], [ew, 0.0], [ew, ell], [0.0, ell]]);
            self.win(&b.out(0.0, ell), (0.12 + ew) / 2.0, 1.1, (ew - 1.0).min(1.3), 1.4, 0);
        }
        self.garden(b, 0.0, w, ell + 0.2, gar, h.fr, h.fl);
    }
    /// A back garden from o0 to o1 behind the house, `l` and `r`: whether its left and right sides are its own to fence
    #[allow(clippy::too_many_arguments)]
    fn garden(&mut self, b: &Fr, u0: f64, u1: f64, o0: f64, o1: f64, l: bool, r: bool) {
        let (w, o1) = (u1 - u0, o1 - 0.12);
        if o1 - o0 < 0.6 { return }
        let mut t = self.dice(b.at(u0, o1, 3.0));
        let deep = o1 - o0;
        let _ = l;
        self.boards(b.p(u1 - 0.05, 0.1), b.p(u1 - 0.05, o1), 1.5);
        if l { self.boards(b.p(u0 + 0.05, 0.1), b.p(u0 + 0.05, o1), 1.5) }
        let _ = r;
        self.boards(b.p(u0, o1), b.p(u1, o1), 1.5);
        if deep < 1.6 { return }
        let (g0, g1) = (o0 + 1.3f64.min(deep * 0.3), o1 - 0.1);
        self.lid(b, "Lawn", u0 + 0.12, u1 - 0.12, g0, g1, PAV + 0.03);
        self.lid(b, "Path", w * 0.74 + u0 - 0.4, w * 0.74 + u0 + 0.4, g0, g1, PAV + 0.05);
        self.bed(b, u1 - 0.8, u1 - 0.15, g0 + 0.2, g1 - 0.2, PAV, 0.6);
        if deep > 5.5 {
            // a shed at the end, a tree, a square of vegetables
            let k = t.of(&[2.0, 2.4]);
            let f = b.out(u0 + 0.3, g1 - 0.2);
            let m = WALL[t.n(4)];
            let (z, zr) = (2.0, 2.9);
            self.skin(&f, m, 0.0, k, -1.8, 0.0, 0.0, z, "flrk");
            for (g, s) in [(f, 1), (f.back(k, 1.8), 0)] { let _ = s; self.m.poly(m, &[g.at(0.0, 0.0, z), g.at(k, 0.0, z), g.at(k / 2.0, 0.0, zr)]) }
            self.roof(&f, 0.0, k, -1.95, 0.15, z, zr, [0.12, 0.12], "Roof2");
            self.door(&f.back(k, 1.8), k / 2.0, 0.1, 0.8, 1.4, "Door", false);
            self.tree(b.p(u0 + w * t.u(0.25, 0.45), g0 + (g1 - g0) * 0.4), t.u(4.6, 6.4), t.u(1.3, 1.8));
        } else if t.f() < 0.65 { self.tree(b.p(u0 + w * 0.35, (g0 + g1) / 2.0 + 0.2), 3.8, 1.1) }
    }
    // ---------------------------------------------------------------- the street level of a house
    /// gable: a small gable on it instead of a balcony
    #[allow(clippy::too_many_arguments)]
    fn porch(&mut self, f: &Fr, p0: f64, p1: f64, zf: f64, s: f64, i: usize, gable: bool) {
        let pd = 1.3;
        let (pc, w) = ((p0 + p1) / 2.0, p1 - p0);
        let g = f.out(0.0, 0.0);
        let (za, zt) = (G1 - 0.42, G1 - 0.02);
        self.door(f, pc, zf, 1.0, 2.15, if i % 2 == 0 { "Door" } else { "Door2" }, true);
        // floor, lattice under it, posts, the frieze, a flat roof with a rail round it
        self.skin(f, "Trim", p0, p1, 0.0, pd, PAV, zf, "flr");
        self.lid(f, "Step", p0, p1, 0.0, pd, zf);
        self.skin(f, "Trim", p0 - 0.08, p1 + 0.08, 0.0, pd + 0.12, za, zt, "flrtu");
        for u in [p0 + 0.12, p1 - 0.12] { self.post(&g, u, pd - 0.12, zf, za) }
        if self.rich() {
            let k = rnd((w - 0.4) / if self.eco > 0 { 0.3 } else { 0.16 });
            for i in 0..k { let u = p0 + 0.2 + (w - 0.4) * (i as f64 + 0.5) / k as f64; self.bx(f, "Trim", u - 0.035, u + 0.035, pd - 0.16, pd - 0.09, za - 0.34, za, "bt") }
            self.bx(f, "Trim", p0 + 0.2, p1 - 0.2, pd - 0.17, pd - 0.07, za - 0.42, za - 0.34, "");
            for (a, k) in [(p0 + 0.22, 1.0), (p1 - 0.22, -1.0)] { self.exo(f, "Trim", &[[a, za - 0.42], [a, za - 0.95], [a + k * 0.1, za - 0.7], [a + k * 0.42, za - 0.42]], pd - 0.15, pd - 0.09, true) }
        } else if self.m.mid() { self.skin(f, "Rail", p0 + 0.2, p1 - 0.2, pd - 0.15, pd - 0.1, za - 0.4, za, "fk") }
        let c = [f.p(p0, 0.0), f.p(p0, pd), f.p(p1, pd), f.p(p1, 0.0)];
        self.lid(f, "Lead", p0, p1, 0.0, pd, zt + 0.02);
        if gable { self.pediment(f, p0 - 0.08, p1 + 0.08, pd - 0.1, zt, zt + (w * 0.42).min(1.0), [0.0; 2], 9, SHIN[i], WALL[i]); self.roof(f, p0 - 0.08, p1 + 0.08, 0.0, pd + 0.28, zt, zt + (w * 0.42).min(1.0), [0.0, 0.0], "Roof2") }
        else { for i in 0..3 { self.rail(c[i], c[i + 1], zt, 0.8) } }
        let sw = (w - 0.5).min(1.35);
        for (a, b) in [(p0 + 0.2, pc - sw / 2.0), (pc + sw / 2.0, p1 - 0.2)] { if self.m.l == 2 { continue } self.rail(f.p(a, pd - 0.12), f.p(b, pd - 0.12), zf, 0.75) }
        self.steps(f, pc - sw / 2.0, pc + sw / 2.0, pd, zf, s - pd - 0.35, "Stone");
    }
    /// the front garden of a house whose steps come down at pc, sw wide
    fn front_garden(&mut self, f: &Fr, h: &Un, pc: f64, sw: f64, s: f64) {
        // the front garden behind its pickets
        let (e, l) = (s - 0.12, |u: f64| f.p(u, s - 0.12));
        let (a, b) = (pc - sw / 2.0 - 0.3, pc + sw / 2.0 + 0.3);
        self.pickets(l(h.u0 + 0.06), l(a)); self.pickets(l(b), l(h.u1 - 0.06));
        if h.fr { self.pickets(f.p(h.u1 - 0.06, e), f.p(h.u1 - 0.06, 0.1)) }
        if !(self.lean() && !h.fl) { self.pickets(f.p(h.u0 + 0.06, 0.1), f.p(h.u0 + 0.06, e)) }
        self.lid(f, "Lawn", b, h.u1 - 0.1, PR + 0.1, e - 0.1, PAV + 0.03);
        self.bed(f, b + 0.05, h.u1 - 0.2, PR + 0.12, PR + 0.85, PAV + 0.03, 0.75);
        self.bed(f, b + 0.05, h.u1 - 0.2, e - 0.6, e - 0.12, PAV + 0.03, 0.42);
    }
    /// A painted shop front between u0 and u1, its glass on the plane o: a stall riser, panes, a lit strip and goods behind them
    #[allow(clippy::too_many_arguments)]
    fn display(&mut self, f: &Fr, u0: f64, u1: f64, o: f64, paint: &str) {
        if u1 - u0 < 0.4 { return }
        let (z0, z1) = (0.62, 2.95);
        self.skin(f, paint, u0, u1, 0.0, o + 0.06, PAV, z0, "flrt");
        self.gl(f, "Shop", u0, u1, o, z0, z1);
        let n = rnd((u1 - u0) / 1.15).max(1);
        self.q(f, "Glow", u0 + 0.06, u1 - 0.06, o + 0.03, z1 - 0.5, z1 - 0.34);
        if !self.m.mid() { return }
        for i in 0..=n { let u = (u0 + (u1 - u0) * i as f64 / n as f64).clamp(u0 + 0.05, u1 - 0.05); let e = self.m.pick(0.05, 0.07, 0.0); self.skin(f, "Trim", u - e, u + e, o, o + 0.08, z0, z1, if self.m.near() { "flr" } else { "f" }) }
        self.skin(f, "Trim", u0, u1, o, o + 0.07, z1 - 0.62, z1 - 0.54, "f");
        for i in 0..n { // what the shop sells, along the foot of the window
            let (a, b) = (u0 + (u1 - u0) * i as f64 / n as f64 + 0.14, u0 + (u1 - u0) * (i + 1) as f64 / n as f64 - 0.14);
            let mut t = self.dice(f.at(a, o, 1.0));
            let m = t.of(&["Goods", "Cloth", "Awn2", "Goods"]);
            self.q(f, m, a, b, o + 0.02, z0 + 0.02, z0 + t.u(0.25, 0.6));
            if self.m.near() { let c = a + (b - a) * t.u(0.2, 0.6); self.q(f, t.of(&["Cloth", "Awn", "Goods"]), c, (c + 0.35).min(b), o + 0.03, z0 + 0.02, z0 + t.u(0.7, 1.0)) }
        }
    }
    /// A striped awning from the wall plane o, its low edge `run` further out
    #[allow(clippy::too_many_arguments)]
    fn awning(&mut self, f: &Fr, u0: f64, u1: f64, o: f64, z: f64, run: f64, m: &str) {
        let n = if self.m.mid() { 2 * rnd((u1 - u0) / 0.8).max(1) + 1 } else { 1 };
        let (z1, w) = (z - run * 0.55, (u1 - u0) / n as f64);
        // (from far off one sheet in the mean colour of its stripes)
        let m = if self.m.mid() { m } else if m == "Awn" { "AwnF" } else { "Awn2F" };
        for i in 0..n {
            let (a, b, m) = (u0 + w * i as f64, u0 + w * (i + 1) as f64, if i % 2 == 0 { m } else { "Cloth" });
            self.m.quad(m, f.at(a, o + run, z1), f.at(b, o + run, z1), f.at(b, o, z), f.at(a, o, z));
            self.q(f, m, a, b, o + run, z1 - 0.24, z1);
            if self.m.near() {
                self.m.quad(m, f.at(a, o, z - 0.02), f.at(b, o, z - 0.02), f.at(b, o + run, z1 - 0.02), f.at(a, o + run, z1 - 0.02));
                self.m.quad(m, f.at(b, o + run - 0.01, z1 - 0.24), f.at(a, o + run - 0.01, z1 - 0.24), f.at(a, o + run - 0.01, z1), f.at(b, o + run - 0.01, z1));
                let p: Vec<V3> = (0..=4).map(|k| { let t = PI * k as f64 / 4.0; f.at((a + b) / 2.0 - t.cos() * w / 2.0, o + run, z1 - 0.24 - t.sin() * 0.1) }).collect();
                self.m.poly(m, &p);
            }
        }
        for (u, l) in [(u0, true), (u1, false)] { // the cheeks
            let p = [f.at(u, o, z), f.at(u, o + run, z1), f.at(u, o, z1)];
            if l { self.m.poly(m, &[p[0], p[2], p[1]]) } else { self.m.poly(m, &p) }
        }
    }
    /// a blank board for the tenant's name, in a moulded frame on the plane o
    fn board(&mut self, f: &Fr, uc: f64, o: f64, z: f64, w: f64) {
        let h = 0.5;
        if w < 1.6 { return }
        if self.m.mid() { self.skin(f, "Accent", uc - w / 2.0 - 0.09, uc + w / 2.0 + 0.09, o, o + 0.05, z - h / 2.0 - 0.09, z + h / 2.0 + 0.09, "flrt") }
        self.q(f, "Sign", uc - w / 2.0, uc + w / 2.0, o + 0.09, z - h / 2.0, z + h / 2.0);
        let p = f.at(uc, o + 0.09, z);
        self.info.boards.push(Board { x: p[0], y: p[1], z: p[2], face: f.o[1].atan2(f.o[0]), w, h });
    }
    fn lamp(&mut self, f: &Fr, u: f64, o: f64, z: f64) {
        if !self.m.near() { return }
        self.bx(f, "Metal", u - 0.02, u + 0.02, 0.0, o + 0.02, z + 0.36, z + 0.41, "k");
        let c = f.p(u, o);
        self.lathe("Glow", c, &[[0.0, z], [0.09, z + 0.03], [0.12, z + 0.26]], 6, 0.0);
        self.lathe("Metal", c, &[[0.15, z + 0.26], [0.0, z + 0.4]], 6, 0.0);
    }
    /// The shop under a house: a door set back between two windows, a board, an awning; at the street corner the door is
    /// cut across the corner and the front runs on round it
    #[allow(clippy::too_many_arguments)]
    fn shop(&mut self, f: &Fr, [u0, u1]: V2, o: f64, corner: bool, dep: f64, s: f64, i: usize, t: &mut Dice) {
        let paint = SHIN[i];
        let door = if i % 2 == 0 { "Door" } else { "Door2" };
        let awn = if (i + self.hue) % 2 == 0 { "Awn" } else { "Awn2" };
        let (zb, zt) = (2.95, G1 + 0.02);
        let e = 0.26;
        // the board that carries the house front
        self.skin(f, paint, u0 + 0.03, u1 - if corner { 0.0 } else { 0.03 }, 0.0, o, zb, zt - 0.3, "flru");
        self.skin(f, "Trim", u0, u1, 0.0, o + 0.22, zt - 0.26, zt, "flrtu");
        self.lid(f, "Lead", u0 + 0.02, u1 - 0.02, 0.0, o + 0.14, zt + 0.02);
        let pier = |b: &mut Self, a: f64| { b.skin(f, "Trim", a, a + e, 0.0, o + 0.08, PAV, zt - 0.26, "flr"); if b.m.near() { b.bx(f, "Trim", a - 0.04, a + e + 0.04, 0.0, o + 0.14, PAV, 0.42, "bk"); b.bx(f, paint, a + 0.06, a + e - 0.06, o + 0.08, o + 0.11, 0.6, 2.7, "bk") } };
        pier(self, u0);
        let (a, b) = (u0 + e, if corner { u1 - CUT } else { u1 - e });
        if !corner { pier(self, u1 - e) }
        let (dw, w) = (1.0, b - a);
        // where the door stands back
        let left = w < 3.4 || t.f() < 0.35;
        let d0 = if corner { b } else if left { a + 0.1 } else { a + (w - dw) * 0.5 };
        if corner { self.display(f, a, b - 0.12, o - 0.1, paint) } else {
            self.display(f, a, d0 - 0.05, o - 0.1, paint);
            self.display(f, d0 + dw + 0.12, b, o - 0.1, paint);
            self.door(f, d0 + dw / 2.0, 0.14, dw - 0.12, 2.15, door, true);
            self.lid(f, "Stone", d0 - 0.05, d0 + dw + 0.12, 0.0, o, PAV + 0.06);
            for (u, m) in [(d0 - 0.05, 'r'), (d0 + dw + 0.12, 'l')] { if u > a + 0.1 && self.m.mid() { self.skin(f, "Trim", u - 0.05, u + 0.05, 0.0, o - 0.02, PAV, zb, &format!("f{m}")) } }
        }
        let bw = (u1 - u0 - 0.9).min(4.6);
        self.board(f, (u0 + u1) / 2.0, o, 3.3, bw);
        if t.f() < 0.8 || corner { self.awning(f, a + 0.05, b - 0.05, o + 0.06, zb - 0.02, 1.15, awn) }
        self.lamp(f, u0 + e / 2.0, o + 0.32, 2.5);
        if corner {
            // the corner: a door across it, a post under the house, and the front runs on along the side street
            let (g, l) = between(f.p(u1 - CUT, o - 0.25), f.p(u1 - 0.25, o - CUT));
            self.skin(&g, paint, 0.0, l, -0.2, 0.0, PAV, zb, "fk");
            self.door(&g, l / 2.0, 0.14, 1.05, 2.15, door, true);
            let c = f.p(u1 - 0.17, o - 0.17);
            if self.m.mid() { let n = self.m.pick(8, 5, 4); self.lathe("Trim", c, &[[0.17, PAV], [0.17, 0.5], [0.1, 0.62], [0.1, 2.6], [0.17, 2.72], [0.17, 2.95]], n, 0.5) }
            let g = f.right(u1);
            let end = 4.6f64.min(dep * 0.45);
            let st = CUT - o;
            self.skin(&g, paint, -0.0, end, 0.0, 0.1, zb, zt - 0.3, "fru");
            self.skin(&g, "Trim", -o - 0.02, end, -0.02, 0.24, zt - 0.27, zt + 0.01, "flrtu");
            for u in [st - 0.02, end - e] { self.skin(&g, "Trim", u, u + e, 0.0, 0.16, PAV, zt - 0.26, "flr") }
            self.display(&g, st - 0.02 + e, end - e, 0.04, paint);
            self.board(&g, (st + end) / 2.0, 0.1, 3.3, (end - st - 0.5).min(3.2));
            self.awning(&g, st + e + 0.05, end - e - 0.05, 0.17, zb - 0.02, 0.95, awn);
        }
        // in front: crates and tubs, a bench
        let (z, r) = (PAV, s - 0.5);
        for (k, u) in [u0 + 0.7, u1 - if corner { CUT + 1.0 } else { 0.8 }].into_iter().enumerate() {
            if t.f() < 0.55 { let c = f.at(u, o + 0.45, z + 0.42); self.tub(f, u, o + 0.45, 0.3, 0.42); let _ = c; }
            else if self.m.near() { for i in 0..3 { let v = u + i as f64 * 0.52 - 0.5; self.bx(f, "Wood", v, v + 0.46, o + 0.25, o + 0.65, z + 0.35, z + 0.6, "b"); self.bx(f, "Wood", v + 0.05, v + 0.41, o + 0.3, o + 0.6, z, z + 0.35, "bt"); let c = f.at(v + 0.23, o + 0.45, z + 0.55); self.blob(if (i + k) % 2 == 0 { "Goods" } else { "Leaf" }, c, 0.2, 0.18, 0.1) } }
        }
        if r > 1.5 && t.f() < 0.5 && self.m.near() { let u = (u0 + u1) / 2.0; self.bx(f, "Wood", u - 0.75, u + 0.75, r - 0.2, r + 0.2, z + 0.4, z + 0.48, ""); for v in [u - 0.6, u + 0.6] { self.bx(f, "Metal", v - 0.04, v + 0.04, r - 0.18, r + 0.18, z, z + 0.4, "b") } }
    }
    fn bench(&mut self, f: &Fr, u: f64, o: f64) {
        self.bx(f, "Wood", u - 0.75, u + 0.75, o - 0.2, o + 0.2, PAV + 0.4, PAV + 0.48, "");
        for v in [u - 0.6, u + 0.6] { self.bx(f, "Metal", v - 0.04, v + 0.04, o - 0.18, o + 0.18, PAV, PAV + 0.4, "b") }
    }
    /// a planted tub
    fn tub(&mut self, f: &Fr, u: f64, o: f64, r: f64, h: f64) {
        if self.m.l == 2 { return }
        let c = f.p(u, o);
        let n = self.m.pick(8, 5, 4);
        self.lathe("Stone", c, &[[r * 0.75, PAV], [r, PAV + h], [r * 0.8, PAV + h], [0.0, PAV + h - 0.02]], n, 0.0);
        self.blob("Green2", at(c, PAV + h - 0.05), r * 1.25, 0.75, 0.3);
    }
    /// The glazed verandah of a tea garden, along the whole row: a boarded foot, panes between slim posts, a lead roof that
    /// leans on the houses; tables, flower boxes and lanterns before it
    #[allow(clippy::too_many_arguments)]
    fn verandah(&mut self, f: &Fr, u0: f64, u1: f64, s: f64, doors: usize) {
        let pr = if s < 3.5 { 1.65 } else { 2.1 };
        let (zs, zb, ze, zr) = (0.68, 2.72, 3.12, G1 - 0.12);
        let l = u1 - u0;
        let n = (2 * rnd(l / 2.3)).max(4);
        let p = l / n as f64;
        let nd = (doors / 4).max(1);
        let is_door = |i: usize| (0..nd).any(|k| i == ((k as f64 + 0.5) / nd as f64 * n as f64) as usize);
        let (g0, g1) = (f.left(u0, 0.0), f.right(u1)); // its two ends
        let g0 = g0.out(0.0, 0.0);
        self.skin(f, "WallC", u0, u1, 0.0, pr, PAV, zs, "flrt");
        self.gl(f, "Shop", u0, u1, pr - 0.08, zs, zb);
        self.skin(f, "Trim", u0, u1, 0.0, pr + 0.05, zb, ze, "flr");
        for (g, a, b) in [(&g0, 0.0, pr), (&g1, -pr, 0.0)] { self.gl(g, "Shop", a, b - 0.02, -0.08, zs, zb); if self.m.mid() { for u in [a + 0.07, (a + b) / 2.0, b - 0.09] { self.skin(g, "Trim", u - 0.07, u + 0.07, -0.08, 0.02, zs, zb, "flr") } } self.m.poly("Trim", &if a == 0.0 { [g.at(0.0, 0.0, ze), g.at(pr, 0.0, ze), g.at(0.0, 0.0, zr)] } else { [g.at(-pr, 0.0, ze), g.at(0.0, 0.0, ze), g.at(0.0, 0.0, zr)] }) }
        let k = (zr - ze) / pr;
        let y = |o: f64| zr - o * k;
        self.slab("Lead", "Trim", [f.at(u0 - 0.12, pr + 0.3, y(pr + 0.3)), f.at(u1 + 0.12, pr + 0.3, y(pr + 0.3)), f.at(u1 + 0.12, -0.5, y(-0.5)), f.at(u0 - 0.12, -0.5, y(-0.5))], 0.1, [[0.0, 0.0], [l, 0.0], [l, pr], [0.0, pr]]);
        for i in 0..=n {
            let u = u0 + p * i as f64;
            let v = u.clamp(u0 + 0.08, u1 - 0.08);
            if self.m.mid() {
                self.skin(f, "Trim", v - 0.08, v + 0.08, pr - 0.08, pr + 0.04, PAV, zb, "flr");
                let e = 0.05; // the ribs of the roof
                self.m.quad("LeadD", f.at(v - e, pr + 0.3, y(pr + 0.3) + 0.04), f.at(v + e, pr + 0.3, y(pr + 0.3) + 0.04), f.at(v + e, 0.0, y(0.0) + 0.04), f.at(v - e, 0.0, y(0.0) + 0.04));
            }
            if i == n { break }
            if is_door(i) {
                self.door(&f.out(0.0, pr + 0.02), u + p / 2.0, PAV + 0.04, p - 0.34, 2.15, "Door", true);
                self.skin(f, "Accent", u - 0.05, u + p + 0.05, pr, pr + 0.28, zb + 0.1, zb + 0.24, "flrtu");
                continue;
            }
            if self.m.mid() { self.skin(f, "Trim", u, u + p, pr - 0.08, pr, zb - 0.5, zb - 0.42, "f"); if self.m.near() { self.bx(f, "Trim", u + p / 2.0 - 0.025, u + p / 2.0 + 0.025, pr - 0.08, pr - 0.01, zs, zb, "kbt"); self.q(f, "Glow", u + 0.1, u + p - 0.1, pr - 0.05, zb - 0.4, zb - 0.3) } }
            let mut t = self.dice(f.at(u, pr, 1.0));
            if t.f() < 0.7 { // a flower box
                self.skin(f, "Wood", u + 0.12, u + p - 0.12, pr + 0.02, pr + 0.3, zs - 0.26, zs, "flrtu");
                if self.m.near() { for j in 0..3 { let c = f.at(u + p * (0.25 + 0.25 * j as f64), pr + 0.16, zs - 0.06); let m = t.of(&["Bloom", "Green2", "Bloom", "Leaf"]); self.blob(m, c, 0.2, 0.36, t.f()) } }
                else { let m = t.of(&["Bloom", "Green2"]); self.skin(f, m, u + 0.14, u + p - 0.14, pr + 0.02, pr + 0.34, zs, zs + 0.26, "flrt") }
            }
            if i % 2 == 1 { self.lamp(&f.out(0.0, pr), u, 0.26, 2.2) }
        }
        // tables on the paving, tubs and a low clipped hedge along the street with ways in
        let mid = if s > 3.5 { (pr + s) / 2.0 } else { (pr + s) / 2.0 + 0.15 };
        let m = rnd(l / 2.7).max(2);
        for i in 0..m {
            let u = u0 + l * (i as f64 + 0.5) / m as f64;
            let near_door = (0..n).any(|k| is_door(k) && (u0 + p * (k as f64 + 0.5) - u).abs() < 1.15);
            if near_door { continue }
            let c = f.p(u, mid);
            self.table(c, PAV, i % 2 == 0 && s > 3.5, Some(f));
            if s < 3.5 { continue }
            let (a, b) = (u - l / m as f64 / 2.0 + 0.5, u + l / m as f64 / 2.0 - 0.5);
            self.skin(f, "Green", a, b, s - 0.46, s - 0.14, PAV, PAV + 0.55, "flrkt");
            self.tub(f, a - 0.32, s - 0.36, 0.26, 0.45);
        }
    }

    // ================================================================ shape 3: the terrace
    /// Where terraces stand: along the south and, on a deep lot, round the corner along the east as one building; the rest
    /// of a big lot has a second one along the north, and gardens in the middle.
    fn terraces(&mut self, gr: u8) {
        let (x, y, e) = (self.w / 2.0, self.d / 2.0, 0.4);
        if self.hue % 2 == 1 { self.tones = ["Roof2", "PatB", "Roof", "PatA"] }
        let first = self.rows(gr)[0];
        let (s, dep) = (first.s, first.dep.min(11.5));
        let most = if self.n > 3 { 11.5 } else { 10.0 };
        let dep = dep.min(most);
        let back = -y + s + dep; // where the south one ends
        let se = if self.w < 12.0 { s.min(2.5) } else if self.w < 23.0 { s.min(3.0) } else { s };
        let de = cl(self.w - se - 4.4, 5.4, most).min(self.w - se - 0.5);
        let wing = y - back >= 7.5 && self.w - se - de > 0.4;
        let xe = if wing { x - se } else { x - 0.75 };
        let f = Fr::new([-x + e, -y + s], [1.0, 0.0]);
        let l = xe + x - e;
        let p = cl((dep * 0.55).min(l * 0.42), 3.5, if self.n > 3 { 6.8 } else { 5.6 });
        let long = (l + if wing { self.d } else { 0.0 }) * (self.n + 2) as f64;
        self.eco = (long > 200.0) as u8 + (long > 345.0) as u8;
        self.terrace_row(&f, l, dep, s, gr, 0.0, l - p, 0, wing, de);
        self.pavilion(&f, l, p, dep, if wing { se } else { 0.7 }, s, gr, wing);
        let g = Fr::new([xe, -y + s], [0.0, 1.0]);
        if !wing {
            // its side street front beyond the pavilion: the same wall, windows and one bay
            self.side(&g, p, dep);
            self.info.area += l * dep * self.n as f64 * 0.94;
            let n = rnd((l - p) / 5.0).max(1) + 1;
            let b = f.back(l, dep);
            for k in 0..n { let (a, c) = (l * k as f64 / n as f64, l * (k + 1) as f64 / n as f64); self.garden(&b.out(a, 0.0), 0.0, c - a, 0.2, y - back, k + 1 == n, k == 0) }
            return;
        }
        let le = 2.0 * y - s - e;
        self.terrace_row(&g, le, de, se, gr, p, le, 1, true, dep);
        self.info.area += (l * dep + (le - dep) * de) * self.n as f64 * 0.94;
        // behind: a shared garden, and on a big lot another terrace along the north
        let (x0, x1, y0, mut y1) = (-x + 0.15, xe - de, back, y - 0.15);
        let (rw, rd) = (x1 - x0, y1 - y0);
        if rw > 13.0 && rd > 20.0 {
            let dn = cl(rd * 0.4, 7.5, most);
            let ln = rw - 3.0;
            let h = Fr::new([x0 + 0.25 + ln, y1 - 2.9], [-1.0, 0.0]);
            self.terrace_row(&h, ln, dn, 3.0, 1, 0.0, ln, 2, false, 0.0);
            self.info.area += ln * dn * self.n as f64 * 0.94;
            y1 -= 2.9 + dn;
        }
        self.square(x0, y0, x1, y1);
    }
    fn high(&self) -> (usize, f64) { let nb = if self.n > 3 { self.n - 1 } else { self.n }; (nb, G1 + (nb - 1) as f64 * FL + 0.25) }
    /// A joined terrace on the front f, `l` long: houses between a and b, one cornice, one mansard over all of it.
    /// wing: another part of the terrace joins it at the corner
    #[allow(clippy::too_many_arguments)]
    fn terrace_row(&mut self, f: &Fr, l: f64, dep: f64, s: f64, gr: u8, a: f64, b: f64, ri: usize, wing: bool, other: f64) {
        let (nb, ze) = self.high();
        let n = rnd((b - a) / if self.n > 3 { 5.8 } else { 5.2 }).max(1);
        let w = (b - a) / n as f64;
        let zf = if gr == 1 { if s < 2.95 { 0.62 } else { 0.8 } } else { 0.14 };
        let bk = f.back(l, dep);
        let mut party = vec![];
        for k in 0..n {
            let (u0, u1) = (a + w * k as f64, a + w * (k + 1) as f64);
            let i = (self.hue + ri + k * self.step) % 4;
            let (wall, shin) = (WALL[i], SHIN[i]);
            let mut t = self.dice([ri as f64, k as f64, 4.0]);
            let r = [f.p(u0, 0.0), f.p(u1, 0.0), f.p(u1, -dep), f.p(u0, -dep)];
            self.m.prism("Brick", &r, 0.0, 0.62, None, None);
            self.m.prism(wall, &r, 0.62, ze, None, None);
            // the stacked bay, and the windows beside it
            let narrow = w < 3.9;
            let bw = (w * 0.46).clamp(1.8, 2.7);
            let (b0, b1) = if narrow { (u1 - 0.2 - bw.min(w * 0.5), u1 - 0.2) } else { (u1 - 0.3 - bw, u1 - 0.3) };
            let fl: Vec<V2> = (if gr == 1 { 0 } else { 1 }..nb).map(|k| if k == 0 { [zf + 0.85, 1.85] } else { [G1 + (k - 1) as f64 * FL + 0.75, 1.75] }).collect();
            if nb > 1 || gr == 1 { self.bay(f, b0, b1, 0.8, if gr == 1 { 0.0 } else { G1 - 0.05 }, ze - 0.05, &fl, wall, shin, false) }
            self.cornice(f, (b0 - 0.14).max(a), b1 + 0.14, 1.02, ze + 0.012, false);
            self.brackets(f, &[b0 - 0.04, b1 + 0.04], 0.95, ze - 0.12, 0.7);
            let (p0, p1) = (u0 + 0.2, b0 - 0.12);
            let pc = (p0 + p1) / 2.0;
            for k in 1..nb { self.win(f, pc, G1 + (k - 1) as f64 * FL + 0.75, (w * 0.19).clamp(0.7, 1.1), 1.8, 2 - (k % 2) as u8) }
            match gr {
                1 => {
                    let h = Un { u0, u1, dep, s, ze, zr: ze, nb, i, style: 0, gr, fl: k == 0, fr: false, low: false };
                    self.porch(f, p0, p1, zf, s, i, true);
                    self.front_garden(f, &h, pc, (p1 - p0 - 0.5).min(1.35), s);
                }
                2 => self.shop(f, [u0, u1], PR, false, dep, s, i, &mut t),
                _ => self.door(f, pc, zf, 1.0, 2.15, if i % 2 == 0 { "Door" } else { "Door2" }, false),
            }
            for u in [u0, u1] { if u > a + 0.1 || k > 0 || !wing { let (x, y) = ((u - 0.15).max(0.0), (u + 0.15).min(l)); self.skin(f, "Trim", x, y, 0.0, 0.12, if gr == 1 { 0.0 } else { G1 }, ze - 0.4, "flr") } }
            // on the roof: a dormer over the bay, one over the door
            let g = f.out(0.0, 0.0);
            self.dormer(&g, (b0 + b1) / 2.0, 0.12, 1.75, 1.35, ze + 0.3, MS, wall, self.tones[0]);
            if !narrow { self.dormer(&g, pc, 0.12, 1.2, 1.3, ze + 0.3, MS, wall, self.tones[0]) }
if k > 0 { party.push(u0) }
            // the back: windows, a door, a dormer
            let (v0, v1) = (l - u1, l - u0);
            // (none where the other part of the terrace stands)
            let clear = |v: f64, e: f64| !wing || if ri == 0 { v > other + e } else { v < l - other - e };
            for q in 0..nb { for c in [0.27, 0.73] { if q == 0 && c > 0.5 || !clear(v0 + (v1 - v0) * c, 0.8) { continue } self.win(&bk, v0 + (v1 - v0) * c, if q == 0 { 1.45 } else { G1 + (q - 1) as f64 * FL + 0.75 }, 1.0, 1.7, 0) } }
            if clear(v0 + w * 0.73, 0.9) {
                self.door(&bk, v0 + w * 0.73, 0.62, 0.95, 2.1, "Door2", false);
                self.skin(&bk, "Step", v0 + w * 0.73 - 0.7, v0 + w * 0.73 + 0.7, 0.0, 0.95, PAV, 0.6, "flrt");
            }
            if clear((v0 + v1) / 2.0, 0.5) { self.dormer(&bk, (v0 + v1) / 2.0, 0.12, 1.6, 1.3, ze + 0.3, MS, wall, self.tones[0]) }
        }
        // the free end walls
        let ends: &[(Fr, bool)] = &[(f.left(0.0, dep), a < 0.1), (f.right(l), !wing || ri == 1)];
        for (g, free) in ends {
            if !free { continue }
            for q in 0..nb { for c in [0.25, 0.72] { self.win(g, dep * c, if q == 0 { 1.45 } else { G1 + (q - 1) as f64 * FL + 0.75 }, 1.0, 1.7, 1) } }
            self.cornice(g, 0.0, dep, 0.3, ze, false);
            self.skin(g, "Trim", 0.0, dep, 0.0, 0.08, G1 - 0.3, G1 - 0.05, "ft");
            for u in [0.0, dep - 0.28] { self.skin(g, "Trim", u, u + 0.28, 0.0, 0.1, 0.0, ze - 0.4, "flr") }
        }
        self.cornice(f, a, b, 0.5, ze, true);
        self.cornice(&bk, 0.0, l, 0.3, ze, false);
        // the mansard: steep patterned sides, low metal slopes on top
        let inn = if ri == 1 { 0.03 } else { 0.0 }; // (two parts meet with no two faces in one plane)
        self.mansard(f, [inn, l - if ri == 0 && wing { 0.03 } else { 0.0 }], dep, ze + 0.3, inn, if !wing { [0.0; 2] } else if ri == 0 { [1.0, other] } else { [2.0, other] }, &party, [ri != 1, ri > 0]);
        if gr == 3 && ri < 2 { self.verandah(f, a, l + if ri == 0 { 0.3 } else { 0.0 }, s, n * 2) }
    }
    /// A deep cornice on brackets from u0 to u1, its top at ze + 0.3
    fn cornice(&mut self, f: &Fr, u0: f64, u1: f64, o: f64, ze: f64, front: bool) {
        self.skin(f, "Trim", u0, u1, 0.0, o + 0.12, ze + 0.1, ze + 0.3, "flrtu");
        if o > 0.2 { self.lid(f, "Lead", u0 + 0.06, u1 - 0.06, 0.0, o + 0.02, ze + 0.315) }
        self.skin(f, "Trim", u0, u1, 0.0, o, ze - 0.12, ze + 0.1, "flru");
        self.skin(f, "Trim", u0, u1, 0.0, 0.1, ze - 0.42, ze - 0.12, "f");
        if front && self.m.mid() {
            let n = rnd((u1 - u0) / self.m.pick(0.85, 1.7, 9.0)).max(1);
            let us: Vec<f64> = (0..=n).map(|i| u0 + 0.12 + (u1 - u0 - 0.24) * i as f64 / n as f64).collect();
            self.brackets(f, &us, o - 0.06, ze - 0.12, 0.6);
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn mansard(&mut self, f: &Fr, [u0, u1]: V2, dep: f64, z: f64, inn: f64, join: V2, party: &[f64], ends: [bool; 2]) {
        let e = (MH / MS).min(dep * 0.3);
        let mh = e * MS;
        let ring = |k: f64| [f.p(u0 + k, -inn - k), f.p(u1 - k, -inn - k), f.p(u1 - k, -dep + k), f.p(u0 + k, -dep + k)];
        let zt = z + mh - inn;
        self.m.loft(self.tones[0], &ring(0.0), &ring(e), z, zt);
        for i in 0..4 { // on each side: two rows of pale slates cut to points, a moulded edge on top
            let (r0, r1) = (ring(0.0), ring(e));
            let j = (i + 1) % 4;
            let (g, l) = between(r0[i], r0[j]);
            let y = |k: f64| (z + mh * k, 0.03 - e * k);
            let t = |u: f64, k: f64| { let (z, o) = y(k); g.at(u, o, z) };
            if self.m.near() {
                let n = rnd((l - 2.0 * e) / if self.eco > 0 { 1.1 } else { 0.62 }).max(1);
                for r in [0.3, 0.62] { for q in 0..n {
                    let u = e + (l - 2.0 * e) * (q as f64 + 0.5) / n as f64;
                    let w = (l - 2.0 * e) / n as f64 * 0.46;
                    self.m.quad(self.tones[1], t(u, r - 0.12), t(u + w, r), t(u, r + 0.12), t(u - w, r));
                } }
            } else { for r in [0.3, 0.62] { self.m.quad(self.tones[1], t(e * r, r - 0.055), t(l - e * r, r - 0.055), t(l - e * r, r + 0.055), t(e * r, r + 0.055)) } }
            let (g, l) = between(r1[i], r1[j]);
            // where the other part of an L joins on, the edge stops
            let cut = (join[1] - 2.0 * e).max(0.0);
            let (g, l) = match (join[0] as i32, i) { (1, 1) | (2, 3) => continue, (1, 2) => (g.out(cut, 0.0), l - cut), (2, 2) => (g, l - cut), _ => (g, l) };
            if l < 0.3 { continue }
            self.skin(&g, "Trim", -0.05, l + 0.05, -0.28, 0.1, zt - 0.1, zt + 0.16, "fkt");
            if self.m.near() && self.eco < 2 { // iron cresting
                self.bx(&g, "Metal", 0.0, l, -0.1, -0.06, zt + 0.3, zt + 0.34, "");
                let n = rnd(l / if self.eco > 0 { 0.9 } else { 0.42 }).max(1);
                for q in 0..n { let u = l * (q as f64 + 0.5) / n as f64; self.m.poly("Metal", &[g.at(u - 0.09, -0.07, zt + 0.16), g.at(u + 0.09, -0.07, zt + 0.16), g.at(u, -0.07, zt + 0.55)]); self.m.poly("Metal", &[g.at(u + 0.09, -0.07, zt + 0.16), g.at(u - 0.09, -0.07, zt + 0.16), g.at(u, -0.07, zt + 0.55)]) }
            }
        }
        let oe = (MH / MS).min(join[1] * 0.3);
        self.crown(f, [u0 + e, u1 - e], [inn + e, dep - e], zt, [join[0], join[1] - 2.0 * oe], party, ends)
    }
    /// The top over steep slopes: low metal slopes with standing seams up to one ridge, hipped at the free ends; where another
    /// part of a terrace joins on (`join`: at which end, how wide its top is) the two meet in a hip and a valley. Party walls
    /// come up through it and carry the stacks; between some of them the whole top of a house is a deck. The edges x along f,
    /// y in depth behind it; `ends`: which ends have a stack.
    #[allow(clippy::too_many_arguments)]
    fn crown(&mut self, f: &Fr, [x0, x1]: V2, [y0, y1]: V2, z: f64, join: V2, party: &[f64], ends: [bool; 2]) {
        let (half, side) = ((y1 - y0) / 2.0, join[0] as i32);
        let (ym, oh) = (y0 + half, if side > 0 { join[1] / 2.0 } else { half });
        let h = (half.min(oh) * 0.5).clamp(half.min(1.0) * 0.8, 1.9);
        let hr = half.min(if side > 0 { x1 - x0 - oh - 0.1 } else { (x1 - x0) * 0.48 });
        let (ra, rb) = (x0 + if side == 2 { oh } else { hr }, x1 - if side == 1 { oh } else { hr });
        // where a house may be a deck: clear of the hips and of the other part
        let (ca, cb) = (if side == 2 { x0 + 2.0 * oh } else { ra } - 0.05, if side == 1 { x1 - 2.0 * oh } else { rb } + 0.05);
        let walls: Vec<f64> = party.iter().copied().filter(|u| *u > ca && *u < cb).collect();
        let mut t = self.dice([x0, y1, 7.0]);
        let first = t.n(walls.len().saturating_sub(1).min(3));
        let deck = |i: usize| i >= first && (i - first) % 3 == 0 && half > 1.3;
        let mut segs: Vec<(f64, f64, bool)> = vec![];
        let mut a = x0;
        for i in 0..walls.len() {
            let on = i + 1 < walls.len() && deck(i);
            let was = i > 0 && deck(i - 1);
            if self.m.l < 2 || on || was { segs.push((a, walls[i], was)); a = walls[i] }
        }
        segs.push((a, x1, false));
        let k = h / half;
        for (a, b, open) in segs {
            if open { self.roof_deck(f, a, b, y0, y1, z); continue }
            for front in [true, false] {
                // the back runs on under the roof of the other part
                let (a, b) = if front { (a, b) } else { (if side == 2 { a.max(ra) } else { a }, if side == 1 { b.min(rb) } else { b }) };
                if b - a < 0.05 { continue }
                let top = |u: f64| { let l = if !front && side == 2 { 1.0 } else { (u - x0) / (ra - x0) }; let r = if !front && side == 1 { 1.0 } else { (x1 - u) / (x1 - rb) }; l.min(r).clamp(0.0, 1.0) };
                let p = |u: f64, t: f64, up: f64| f.at(u, if front { -y0 - half * t } else { half * t - y1 }, z + h * t + up);
                let mut q = vec![p(a, 0.0, 0.0), p(b, 0.0, 0.0)];
                for u in [b, rb, ra, a] { if (u == a || u == b || u > a + 0.02 && u < b - 0.02) && top(u) > 0.01 { q.push(p(u, top(u), 0.0)) } }
                if !front { q.reverse() }
                self.m.poly("Zinc", &q);
                if self.m.mid() { // standing seams
                    let n = rnd((b - a) / self.m.pick(if self.eco > 0 { 1.5 } else { 0.95 }, 1.9, 9.0)).max(1);
                    let e = self.m.pick(0.045, 0.09, 0.0);
                    for i in 0..n { let u = a + (b - a) * (i as f64 + 0.5) / n as f64; let t = top(u); if t < 0.15 { continue } let mut q = [p(u - e, 0.0, 0.05), p(u + e, 0.0, 0.05), p(u + e, t, 0.05), p(u - e, t, 0.05)]; if !front { q.reverse() } self.m.poly("ZincD", &q) }
                }
            }
            let (c, d) = (a.max(ra), b.min(rb));
            if self.m.mid() && d > c { self.skin(f, "ZincD", c, d, -ym - 0.11, -ym + 0.11, z + h - 0.12, z + h + 0.09, "lrtfk") }
            if d - c > 2.0 && half > 1.5 && self.dice([c, y0, 2.0]).f() < 0.6 { self.skylight(&f.out(0.0, -y0), (c + d) / 2.0, z, k, half * 2.4) }
        }
        let mut hips = vec![];
        if side != 2 { self.m.poly("Zinc", &[f.at(x0, -y1, z), f.at(x0, -y0, z), f.at(ra, -ym, z + h)]); hips.extend([(x0, y0, ra), (x0, y1, ra)]) }
        if side != 1 { self.m.poly("Zinc", &[f.at(x1, -y0, z), f.at(x1, -y1, z), f.at(rb, -ym, z + h)]); hips.extend([(x1, y0, rb), (x1, y1, rb)]) } else { hips.push((x1, y0, rb)) }
        if self.m.mid() { for (x, y, r) in hips { // rolls over the hips
            let (g, l) = between(f.p(x, -y), f.p(r, -ym));
            let e = 0.11;
            self.m.quad("ZincD", g.at(0.0, e, z + 0.05), g.at(l, e, z + h + 0.05), g.at(l, -e, z + h + 0.05), g.at(0.0, -e, z + 0.05))
        } }
        // the party walls, coped in stone, each with its stack
        let r = f.right(0.0);
        let n = walls.len();
        for (i, u) in walls.iter().enumerate() {
            let by = i + 1 < n && deck(i) || i > 0 && deck(i - 1);
            if self.m.mid() || by {
                let e = 0.17;
                self.exu(f, "Brick", &[[-y0 - 0.02, z - 0.1], [-y0 - 0.02, z + 0.5], [-ym, z + h + 0.42], [0.02 - y1, z + 0.5], [0.02 - y1, z - 0.1]], u - e, u + e);
                if self.m.mid() { for y in [-y0 + 0.05, -0.05 - y1] { self.exu(f, "Stone", &[[y, z + 0.5], [y, z + 0.62], [-ym, z + h + 0.54], [-ym, z + h + 0.42]], u - e - 0.07, u + e + 0.07) } }
            }
            if self.eco < 2 || i % 2 == 0 { self.chimney(f.p(*u, -ym), &r, z + h * 0.5, z + h + 1.35, 1.5) }
        }
        if ends[0] { self.chimney(f.p(ra, -ym), &r, z, z + h + 1.2, 1.3) }
        if ends[1] { self.chimney(f.p(rb, -ym), &r, z, z + h + 1.2, 1.3) }
    }
    /// The whole top of one house of a terrace as a deck between its party walls, from a to b
    fn roof_deck(&mut self, f: &Fr, a: f64, b: f64, y0: f64, y1: f64, z: f64) {
        let (z, w) = (z + 0.06, b - a);
        self.lid(f, "Wood", a, b, -y1, -y0, z);
        for y in [-y0 - 0.12, 0.12 - y1] { self.rail(f.p(a + 0.17, y), f.p(b - 0.17, y), z + 0.1, 0.85) }
        let mut t = self.dice(f.at(a, y1, z));
        self.table(f.p(a + w * t.u(0.35, 0.65), -(y0 + y1) / 2.0), z, true, None);
        self.bed(f, a + 0.3, b - 0.3, 0.3 - y1, 0.95 - y1, z, 0.8);
        self.bed(f, a + 0.3, b - 0.3, -y0 - 0.85, -y0 - 0.3, z, 0.5);
    }
    /// the side street front of a terrace that does not go round the corner, from a to b
    fn side(&mut self, g: &Fr, a: f64, b: f64) {
        let (nb, ze) = self.high();
        let i = (self.hue + 2) % 4;
        let r = [g.p(a - 0.3, 0.0), g.p(b, 0.0), g.p(b, -1.0), g.p(a - 0.3, -1.0)];
        self.m.prism("Brick", &r, 0.0, 0.62, None, None);
        self.m.prism(WALL[i], &r, 0.62, ze, None, None);
        self.cornice(g, a, b, 0.5, ze, true);
        let n = rnd((b - a) / 2.6).max(1);
        for k in 0..n { let u = a + (b - a) * (k as f64 + 0.5) / n as f64; for q in 0..nb { self.win(g, u, if q == 0 { 1.45 } else { G1 + (q - 1) as f64 * FL + 0.75 }, 1.05, 1.75, 2 - (q % 2) as u8) } self.dormer(g, u, 0.12, 1.4, 1.3, ze + 0.3, MS, WALL[i], self.tones[0]) }
        self.skin(g, "Trim", a, b, 0.0, 0.1, G1 - 0.3, G1 - 0.05, "ft");
    }
    /// The corner house: a storey piece higher, standing a little out of both fronts, under a steep roof of its own
    #[allow(clippy::too_many_arguments)]
    fn pavilion(&mut self, f0: &Fr, l: f64, p: f64, dep: f64, se: f64, s0: f64, gr: u8, wing: bool) {
        let (nb, z0) = self.high();
        let (e, i) = (0.3, (self.hue + 2) % 4);
        let f = f0.out(0.0, e);
        let s = s0 - e;
        let (u0, u1, d) = (l - p, l + e, p + e);
        let ze = z0 + 1.35;
        let ring = [f.p(u0, 0.0), f.p(u1, 0.0), f.p(u1, -d), f.p(u0, -d)];
        let o = 0.14;
        if !wing { let r = [f0.p(l - p - 0.1, -0.3), f0.p(l - 0.02, -0.3), f0.p(l - 0.02, -dep), f0.p(l - p - 0.1, -dep)]; self.m.prism(WALL[i], &r, 0.0, z0, None, None) }
        let cut = gr == 2;
        if cut { let c = CUT - o + 0.25; self.m.prism(WALL[i], &[f.p(u0, 0.0), f.p(u1 - c, 0.0), f.p(u1, -c), f.p(u1, -d), f.p(u0, -d)], 0.0, G1, None, None) } else { self.m.prism("Brick", &ring, 0.0, 0.62, None, None) }
        self.m.prism(WALL[i], &ring, if cut { G1 } else { 0.62 }, ze, None, None);
        let g = f.right(u1);
        let zf = if gr == 1 { 0.62 } else { 0.14 };
        for (h, a, b) in [(&f, u0, u1), (&g, 0.0, d)] {
            let c = (a + b) / 2.0;
            for k in 0..nb {
                let z = if k == 0 { if gr == 3 && a == 0.0 { self.garden_door(h, c, b - a) } if gr != 1 { continue } zf + 0.85 } else { G1 + (k - 1) as f64 * FL + 0.75 };
                if k == 1 { // a wide bay on the first floor, pairs of windows elsewhere
                    let w = (b - a - 1.0).min(3.0);
                    self.bay(h, c - w / 2.0, c + w / 2.0, 0.6, z - 0.8, z + 2.0, &[[z, 1.75]], WALL[i], SHIN[i], true);
                } else { for q in [-1.0, 1.0] { self.win(h, c + q * (b - a) * 0.2, z, 0.95, 1.8, 1) } }
            }
            // a band of panels under its cornice
            self.skin(h, "Trim", a, b, 0.0, 0.1, z0 - 0.1, z0 + 0.12, "ft");
            let (n, i) = (rnd((b - a - 0.6) / 1.7).max(2), i);
            let c = (b - a - 0.6) / n as f64;
            for k in 0..n { let u = a + 0.3 + c * (k as f64 + 0.5); self.q(h, SHIN[i], u - c / 2.0 + 0.16, u + c / 2.0 - 0.16, 0.05, z0 + 0.26, z0 + 0.92) }
            for u in [a + 0.14, b - 0.14] { self.skin(h, "Trim", u - 0.14, u + 0.14, 0.0, 0.1, if gr == 1 { 0.0 } else { G1 }, ze - 0.1, "flr") }
        }
        let (bk, lf) = (f.back(u1, d), f.left(u0, d));
        for (h, a, b, o) in [(&f, u0, u1, 0.55), (&g, 0.0, d, 0.55), (&bk, 0.0, p + e, 0.3), (&lf, 0.0, d, 0.3)] {
            self.skin(h, "Trim", a - o, b + o, 0.0, o, ze - 0.05, ze + 0.25, "flrtu");
            if self.m.mid() { let n = rnd((b - a) / 0.9).max(1); let us: Vec<f64> = (0..=n).map(|k| a + 0.1 + (b - a - 0.2) * k as f64 / n as f64).collect(); self.brackets(h, &us, o - 0.06, ze - 0.05, 0.5) }
        }
        // the roof: steep, a little bell-shaped, with a dormer to each street, an edge and a finial
        let r = |k: f64| [f.p(u0 - 0.35 + k, 0.35 - k), f.p(u1 + 0.35 - k, 0.35 - k), f.p(u1 + 0.35 - k, -d - 0.35 + k), f.p(u0 - 0.35 + k, -d - 0.35 + k)];
        let hh = (p * 0.8).clamp(3.0, 4.2);
        let (k1, k2) = (0.8, p * 0.5 - 0.25);
        self.m.loft(self.tones[0], &r(0.0), &r(k1), ze + 0.25, ze + 0.25 + hh * 0.35);
        self.m.loft(self.tones[0], &r(k1), &r(k2), ze + 0.25 + hh * 0.35, ze + 0.25 + hh);
        let zt = ze + 0.25 + hh;
        self.m.poly_uv("Zinc", &r(k2).map(|p| at(p, zt + 0.02)), &r(k2), [0.0; 2]);
        for i in 0..4 {
            let (h, l) = between(r(k2)[i], r(k2)[(i + 1) % 4]);
            self.skin(&h, "Trim", -0.08, l + 0.08, -0.2, 0.08, zt - 0.1, zt + 0.16, "fkt");
            if self.m.near() { let n = rnd(l / 0.4).max(1); for q in 0..n { let u = l * (q as f64 + 0.5) / n as f64; for (a, o) in [(0.1, -0.06), (-0.1, -0.06)] { self.m.poly("Metal", &[h.at(u - a, o, zt + 0.16), h.at(u + a, o, zt + 0.16), h.at(u, o, zt + 0.65)]) } } }
            let (za, zb) = (ze + 0.25 + hh * 0.5, ze + 0.25 + hh * 0.62); // a pale course round it
            let q = |z: f64| k1 + (k2 - k1) * (z - ze - 0.25 - hh * 0.35) / (hh * 0.65) - 0.03;
            let (a, b) = (r(q(za)), r(q(zb)));
            let j = (i + 1) % 4;
            self.m.quad(self.tones[1], at(a[i], za), at(a[j], za), at(b[j], zb), at(b[i], zb));
        }
        for c in r(k2 + 0.1) { self.finial(c, zt + 0.1, 1.0) }
        for (h, a, b) in [(&f, u0, u1), (&g, 0.0, d)] { self.dormer(&h.out(0.0, 0.35), (a + b) / 2.0, 0.45, 1.7, 1.35, ze + 0.25, hh * 0.35 / k1, SHIN[i], self.tones[0]) }
        // its foot
        let mut t = self.dice([l, p, 1.0]);
        match gr {
            1 => {
                self.lid(&f, "Lawn", u0, u1 + se - 0.25, 0.1, s - 0.2, PAV + 0.03);
                if wing { self.lid(&f, "Lawn", u1 + 0.05, u1 + se - 0.5, -d, 0.1, PAV + 0.03) }
                let q = [f.p(u0 + 0.06, s - 0.12), f.p(l + se - 0.12, s - 0.12), f.p(l + se - 0.12, -d + 0.2)];
                self.pickets(q[0], q[1]); self.pickets(q[1], q[2]);
                self.bed(&f, u0 + 0.2, u1, 0.1, 0.8, PAV + 0.03, 0.75);
                if wing { self.bed(&g, 0.3, d, 0.1, 0.7, PAV + 0.03, 0.75); if s > 2.6 && se > 2.4 { self.tree(f.p(l + se * 0.55, s * 0.5), 4.6, 1.15); self.bed(&f, u1 + 0.5, l + se - 0.4, s - 0.75, s - 0.3, PAV + 0.03, 0.45) } }
            }
            2 => self.shop(&f, [u0, u1], o, true, if wing { 2.0 * d } else { 2.0 * d.min(5.0) }, s, i, &mut t),
            _ => { if wing && s > 2.4 && se > 2.4 { let c = f.p(l + se * 0.5, s * 0.45); self.table(c, PAV, true, None); for (u, o) in [(l + se - 0.35, s - 0.35), (l + se - 0.35, s * 0.1)] { self.tub(&f, u, o, 0.28, 0.45) } } self.tub(&g, d - 0.4, if se > 1.0 { 0.5 } else { 0.3 }, 0.25, 0.45) }
        }
    }
    /// the side of a corner house with a tea garden: a door between two tall windows
    fn garden_door(&mut self, h: &Fr, c: f64, w: f64) {
        self.door(h, c, 0.14, 1.1, 2.2, "Door", true);
        self.skin(h, "Stone", c - 0.8, c + 0.8, 0.0, 0.4, PAV, 0.14, "flrt");
        for q in [-1.0, 1.0] {
            let (u, ww) = (c + q * (w * 0.25 + 0.3), (w * 0.24).min(1.5));
            self.win(h, u, 1.0, ww, 2.0, 1);
        }
    }
    /// A shared garden with a lawn, a path round it, beds and trees
    fn square(&mut self, x0: f64, y0: f64, x1: f64, y1: f64) {
        let (w, d) = (x1 - x0, y1 - y0);
        if w < 0.8 || d < 0.8 { return }
        self.boards([x0 + 0.05, y0], [x0 + 0.05, y1], 1.6);
        self.boards([x0, y1 - 0.05], [x1, y1 - 0.05], 1.6);
        if w < 3.0 || d < 3.0 { return }
        let f = Fr::new([x0, y0], [1.0, 0.0]); // (u east, o south: the garden lies at o < 0)
        self.lid(&f, "Path", 0.2, w, -d + 0.2, -1.2, PAV + 0.02);
        let (a, b, c, e) = (1.1, w - 1.6, -d + 1.1, -2.3);
        if b - a < 1.0 || e - c < 1.0 { return }
        self.lid(&f, "Lawn", a, b, c, e, PAV + 0.05);
        self.bed(&f, a, b, c - 0.7, c - 0.1, PAV + 0.03, 0.7);
        self.bed(&f, a, b, e - 0.05, e + 0.5, PAV + 0.03, 0.5);
        let (n, k) = (rnd(w / 6.0).max(1), rnd(d / 6.0).max(1));
        for i in 0..n { for j in 0..k {
            let mut t = self.dice([i as f64, j as f64, 6.0]);
            let c = f.p(a + (b - a) * (i as f64 + t.u(0.25, 0.75)) / n as f64, c + (e - c) * (j as f64 + t.u(0.25, 0.75)) / k as f64);
            let v = t.f();
            if v < 0.6 { let r = t.u(1.2, 2.1).min(w * 0.3); self.tree(c, t.u(4.4, 7.0), r) } else if v < 0.7 { self.table(c, PAV + 0.05, true, None) }
        } }
    }

    // ================================================================ shape 2: the turret house
    /// One grand house, or a few with gardens between them, each on its own plot of about 13 to 25 m a side
    fn villas(&mut self, gr: u8) {
        let cut = |l: f64, first: f64| if l < first { 1 } else { rnd(l / 19.0).max(2) };
        let (nx, ny) = (cut(self.w, 25.5), cut(self.d, 29.0));
        let (cw, cd) = (self.w / nx as f64, self.d / ny as f64);
        self.eco = (nx * ny * (self.n + 1) > 9) as u8 + (nx * ny * (self.n + 1) > 15) as u8;
        for j in 0..ny { for i in 0..nx {
            let (x, y) = (-self.w / 2.0 + cw * i as f64, -self.d / 2.0 + cd * j as f64);
            let k = i + j * nx;
            let (f, w, d) = if j > 0 && i + 1 == nx { (Fr::new([x + cw, y], [0.0, 1.0]), cd, cw) }
                else if j > 0 && j + 1 == ny { (Fr::new([x + cw, y + cd], [-1.0, 0.0]), cw, cd) }
                else { (Fr::new([x, y], [1.0, 0.0]), cw, cd) };
            let main = j == 0 || i + 1 == nx;
            self.villa(&f, w, d, if main { gr } else { 1 }, k, j == 0 && i + 1 == nx || j > 0 && i + 1 == nx && j + 1 == ny, j == 0 || i + 1 == nx);
        } }
    }
    /// A house on the plot u 0..w, o 0..-d (its street at o = 0). corner: its right side is a street too
    #[allow(clippy::too_many_arguments)]
    fn villa(&mut self, f: &Fr, w: f64, d: f64, gr: u8, k: usize, corner: bool, street: bool) {
        let mut t = self.dice([k as f64, 3.0, 8.0]);
        self.tones = if (self.hue + k) % 2 == 0 { ["Roof", "PatA", "Roof2", "PatB"] } else { ["Roof2", "PatB", "Roof", "PatA"] };
        let big = d >= 14.5;
        let (pd, s) = match gr { 1 => if big { (2.1, 3.7) } else { (1.6, 2.9) }, 2 => (1.25, 2.75), _ => if big { (2.1, 4.5) } else { (1.6, 2.9) } };
        let round = w >= 12.5; // room for the porch to go round the turret
        let mr = if round { pd + 0.35 } else { 0.95 };
        let hw = (w - mr - 0.4).min(if self.n > 3 { 14.0 } else { 12.5 });
        let b = cl(d - s - if d > 20.0 { 6.0 } else { 3.6 }, 4.9, if self.n > 3 { 14.0 } else { 12.5 }).min(d - s - 0.5);
        let ul = w - mr - hw;
        let nb = if self.n > 3 { self.n - 1 } else { self.n };
        let ze = G1 + (nb - 1) as f64 * FL + 0.1;
        let i = (self.hue + k * self.step) % 4;
        let (wall, shin) = (WALL[i], SHIN[i]);
        let h = f.out(ul, -s); // the house's own front
        let ring = [h.p(0.0, 0.0), h.p(hw, 0.0), h.p(hw, -b), h.p(0.0, -b)];
        self.m.prism("Brick", &ring, 0.0, 0.62, None, None);
        self.m.prism(wall, &ring, 0.62, ze, None, None);
        self.info.area += (hw * b + 6.0) * self.n as f64 * 0.95;
        // the main roof: four steep slopes to a flat with a rail
        let (ov, sl) = (0.4, 1.08);
        let run = (hw.min(b) * 0.39).min(4.3);
        let zt = ze + (run + ov) * sl - ov * sl;
        let rr = |k: f64| [h.p(k, -k), h.p(hw - k, -k), h.p(hw - k, -b + k), h.p(k, -b + k)];
        self.m.loft(self.tones[0], &rr(-ov), &rr(run), ze - ov * sl + 0.12, zt);
        for (k0, k1) in [(0.32, 0.42), (0.62, 0.72)] { let y = |k: f64| ze - ov * sl + 0.12 + (zt - ze + ov * sl - 0.12) * k + 0.03; let p = |k: f64| rr(-ov + (run + ov) * k); self.m.loft(self.tones[1], &p(k0), &p(k1), y(k0), y(k1)) }
        let roomy = hw.min(b) - 2.0 * run > 2.1; // else a low metal top nobody goes out on
        if roomy { self.m.poly_uv("Wood", &rr(run).map(|p| at(p, zt)), &rr(run), [0.0; 2]) } else { self.crown(&h, [run, hw - run], [run, b - run], zt, [0.0; 2], &[], [false; 2]) }
        let q = rr(run + 0.12);
        for j in 0..4 {
            let (g, l) = between(rr(run)[j], rr(run)[(j + 1) % 4]);
            self.skin(&g, "Trim", -0.08, l + 0.08, -0.16, 0.08, zt - 0.12, zt + 0.12, "fkt");
            if roomy { self.rail(q[j], q[(j + 1) % 4], zt + 0.12, 0.8) }
            if roomy && self.rich() { let g = Fr { a: q[j], ..*f }; self.bx(&g, "Trim", -0.1, 0.1, -0.1, 0.1, zt, zt + 1.1, "b") }
            let (g, l) = between(rr(0.0)[j], rr(0.0)[(j + 1) % 4]); // the eaves
            self.skin(&g, "Trim", -ov, l + ov, 0.0, ov, ze - 0.42, ze - 0.24, "ftu");
            self.skin(&g, "Trim", 0.0, l, 0.0, 0.1, ze - 0.75, ze - 0.42, "f");
            self.skin(&g, "Trim", 0.0, l, 0.0, 0.1, G1 - 0.3, G1 - 0.05, "ft");
        }
        if hw.min(b) - 2.0 * run > 2.15 {
            self.table(h.p(hw / 2.0, -b / 2.0), zt, true, None);
            self.bed(&h, run + 0.35, hw - run - 0.35, -b + run + 0.25, -b + run + 0.7, zt, 0.6);
            if b - 2.0 * run > 3.4 { self.bed(&h, run + 0.35, hw - run - 0.35, -run - 0.7, -run - 0.25, zt, 0.5) }
        }
        // the turret on the street corner
        let r = cl(hw * 0.19, 1.45, 2.25);
        let (cu, co) = (hw - r * 0.55, -r * 0.55);
        self.turret(&h, cu, co, r, nb, ze, i, gr);
        // the front gable on its bay, on the left
        let gw = (hw * 0.45).min(5.4);
        let zr = (ze + gw / 2.0 * 1.25).min(zt + 0.6);
        self.skin(&h, "Trim", 0.13, gw - 0.13, 0.0, PR + 0.3, ze - 0.08, ze + 0.14, "flrtu");
        self.skin(&h, shin, 0.01, gw - 0.01, 0.0, PR + 0.06, ze - 0.42, ze - 0.08, "flru");
        self.pediment(&h, 0.0, gw, PR, ze, zr, [0.0; 2], t.n(4), shin, wall);
        self.roof(&h, 0.0, gw, -((zr - ze) / sl).min(b * 0.5) - 0.4, PR + 0.42, ze, zr, [0.0, 0.0], self.tones[0]);
        self.brackets(&h, &[0.1, gw - 0.1], PR - 0.04, ze - 0.42, 0.95);
        let z = |k: usize| if k == 0 { 1.55 } else { G1 + (k - 1) as f64 * FL + 0.75 };
        let bw = (gw * 0.72).min(3.4);
        let k0 = if gr == 1 { 0 } else { 1 };
        let fl: Vec<V2> = (k0..nb).map(|k| [z(k), 1.78]).collect();
        self.bay(&h, gw / 2.0 - bw / 2.0, gw / 2.0 + bw / 2.0, PR, if gr == 1 { 0.0 } else { G1 - 0.05 }, ze - 0.42, &fl, wall, shin, false);
        // between gable and turret: the door, windows over it
        let (d0, d1) = (gw + 0.15, cu - (r * r - co * co).sqrt() - 0.1);
        let dc = (d0 + d1) / 2.0;
        for k in 1..nb { if d1 - d0 > 3.4 { for q in [0.27, 0.73] { self.win(&h, d0 + (d1 - d0) * q, z(k), 1.0, 1.78, 1) } } else { self.win(&h, dc, z(k), (d1 - d0 - 0.4).clamp(0.6, 1.1), 1.78, 1) } }
        if dc - 0.2 > gw && hw > 9.0 { self.dormer(&h, dc, 0.35, 1.5, 1.2, ze, sl, shin, self.tones[2]) }
        let zf = if gr == 1 { 0.68 } else { 0.14 };
        self.door(&h, dc, zf, (d1 - d0 - 0.4).clamp(0.8, 1.15), 2.2, "Door", gr == 1 && street);
        // the right side: a gable at right angles over a bay; the left side and the back: windows, a stack, a gable
        let g = h.right(hw);
        let gb = (b * 0.42).min(4.4);
        let vc = b - gb / 2.0 - (b * 0.08).min(0.8);
        let rich = b > 7.5;
        if rich { self.wing_gable(&g, vc, gb, ze, sl, nb, i, 0) }
        let v0 = r * 1.6 + 0.2;
        let v1 = if rich { vc - gb / 2.0 } else { b };
        if v1 - v0 > 1.5 { let n = rnd((v1 - v0) / 2.6).max(1); for q in 0..n { for k in 0..nb { if k == 0 && gr > 1 && round { continue } self.win(&g, v0 + (v1 - v0) * (q as f64 + 0.5) / n as f64, z(k), 1.0, 1.75, 1) } } }
        if v1 - v0 > 2.6 && b > 9.0 { self.dormer(&g, (v0 + v1) / 2.0, 0.35, 1.5, 1.2, ze, sl, shin, self.tones[2]) }
        let g = h.left(0.0, b);
        let n = rnd(b / 3.2).max(2);
        for q in 0..n { let u = b * (q as f64 + 0.5) / n as f64; if (u - b * 0.5).abs() < 0.9 { continue } for k in 0..nb { self.win(&g, u, z(k), 1.0, 1.75, 1) } }
        self.skin(&g, "Brick", b * 0.5 - 0.65, b * 0.5 + 0.65, -0.1, 0.4, 0.0, ze - 0.43, "flrt");
        self.chimney(g.p(b * 0.5, 0.12), &g, ze - 0.6, zt + 0.7, 1.3);
        if ul < 1.0 && b > 8.0 { self.dormer(&g, b * 0.22, 0.4, 1.5, 1.2, ze, sl, shin, self.tones[2]) }
        let g = h.back(hw, b);
        let gb2 = (hw * 0.4).min(4.6);
        if rich { self.wing_gable(&g, hw - gb2 / 2.0 - 0.5, gb2, ze, sl, nb, i, 0) }
        let e = if rich { hw - gb2 - 0.5 } else { hw };
        let n = rnd(e / 2.7).max(1);
        for q in 0..n { let u = e * (q as f64 + 0.5) / n as f64; for k in 0..nb { if k == 0 && q == 0 { continue } self.win(&g, u, z(k), 1.0, 1.7, 1) } }
        let u = e * 0.5 / n as f64;
        self.door(&g, u, 0.62, 0.95, 2.1, "Door2", false);
        self.skin(&g, "Step", u - 0.8, u + 0.8, 0.0, 1.0, PAV, 0.6, "flrt"); self.skin(&g, "Step", u - 0.8, u + 0.8, 1.0, 1.35, PAV, 0.34, "flrt");
        self.chimney(g.p(hw * 0.32, -run - 0.35), &g, zt - 1.2, zt + 1.3, 1.1);
        // the street level goes round the turret
        let start = if gr == 1 { gw + 0.1 } else { 0.0 };
        let mut out: Vec<V2> = vec![[start, pd], [cu, pd]];
        let mut inn: Vec<V2> = vec![[start, -0.3], [cu, -0.3]];
        if round {
            let n = if gr == 2 { 3 } else { self.m.pick(6, 6, 3) };
            for q in 1..=n { let a = PI / 2.0 * q as f64 / n as f64; let rr = pd - co; out.push([cu + a.sin() * rr, co + a.cos() * rr]); inn.push([cu + a.sin() * r * 0.8, co + a.cos() * r * 0.8]) }
            let v = (if rich { vc - gb / 2.0 - 0.15 } else { b * 0.75 }).max(r * 1.3);
            out.push([hw + pd, -v]); inn.push([hw - 0.3, -v]);
        } else { out[1][0] = hw + r * 0.45 + 0.02; inn[1][0] = out[1][0]; }
        self.wrap(&h, &out, &inn, gr, zf, dc, s, i, street, corner);
        self.estate(f, &h, w, d, s, ul, hw, b, pd, round, corner, gr, &mut t, dc, (d1 - d0 - 0.2).clamp(1.0, 1.6));
    }
    /// A gable of width w over a bay as tall as the house, at right angles to the main roof (its slope sl)
    #[allow(clippy::too_many_arguments)]
    fn wing_gable(&mut self, g: &Fr, c: f64, w: f64, ze: f64, sl: f64, nb: usize, i: usize, k0: usize) {
        let f = g.out(c - w / 2.0, 0.0);
        let zr = ze + w / 2.0 * 1.2;
        let bw = (w * 0.66).min(2.8);
        let fl: Vec<V2> = (k0..nb).map(|k| [if k == 0 { 1.55 } else { G1 + (k - 1) as f64 * FL + 0.75 }, 1.75]).collect();
        self.bay(&f, w / 2.0 - bw / 2.0, w / 2.0 + bw / 2.0, 0.62, 0.0, ze - 0.2, &fl, WALL[i], SHIN[i], false);
        self.skin(&f, "Trim", 0.13, w - 0.13, 0.0, 0.92, ze - 0.3, ze + 0.12, "flrtu");
        self.pediment(&f, 0.0, w, 0.64, ze, zr, [0.0; 2], 1 + (nb + i) % 3, SHIN[i], WALL[i]);
        self.roof(&f, 0.0, w, -(zr - ze) / sl - 0.4, 0.64 + 0.42, ze, zr, [0.0, 0.0], self.tones[0]);
    }
    /// A round turret about (cu, co): walls, a window on every second face, a belvedere, and a bell-shaped pointed roof
    #[allow(clippy::too_many_arguments)]
    fn turret(&mut self, h: &Fr, cu: f64, co: f64, r: f64, nb: usize, ze: f64, i: usize, gr: u8) {
        let c = h.p(cu, co);
        let n = self.m.pick(16, 16, 8);
        let a0 = h.o[1].atan2(h.o[0]) / (2.0 * PI) * n as f64 - 0.5; // a face looks straight at the street
        let pts = |r: f64| ngon(c[0], c[1], r, n, a0);
        let zt = ze + 2.05;
        self.m.prism("Brick", &pts(r), 0.0, 0.62, None, None);
        self.m.prism(WALL[i], &pts(r), 0.62, ze - 0.35, None, None);
        self.m.prism(SHIN[i], &pts(r), ze - 0.35, zt, None, None);
        for (z, e, hh) in [(ze - 0.55, 0.1, 0.3), (zt - 0.05, 0.4, 0.3)] { self.m.prism("Trim", &pts(r + e), z, z + hh, Some("Trim"), Some("Trim")) }
        for k in 1..nb { let z = G1 + (k - 1) as f64 * FL; if self.m.mid() { self.m.prism("Trim", &pts(r + 0.07), z - 0.3, z - 0.02, Some("Trim"), None) } }
        let ring = pts(r);
        for q in 0..n {
            let (g, l) = between(ring[q], ring[(q + 1) % n]);
            let s = g.o[0] * h.o[0] + g.o[1] * h.o[1]; // how far it looks to the street, and to the right
            let e = g.o[0] * h.d[0] + g.o[1] * h.d[1];
            let lights = if n == 16 { q % 2 == 0 } else { true };
            if lights { let w = (l * 1.25).min(0.95) * if n == 16 { 1.0 } else { 0.8 }; self.win_on(&g, l / 2.0, ze + 0.14, w, 1.35) }
            if s < -0.1 && e < 0.75 || e < -0.45 { continue }
            for k in 0..nb { if k == 0 && gr > 1 || !lights { continue } self.win_on(&g, l / 2.0, if k == 0 { 1.55 } else { G1 + (k - 1) as f64 * FL + 0.7 }, (l * 1.25).min(1.0) * if n == 16 { 1.0 } else { 0.8 }, 1.85) }
        }
        let (z, hh) = (zt + 0.25, r * 2.75);
        let prof = [[r + 0.45, z - 0.05], [r * 0.78, z + hh * 0.22], [r * 0.4, z + hh * 0.58], [0.0, z + hh]];
        for w in prof.windows(2) {
            let (a, b) = (pts(w[0][0]), pts(w[1][0].max(0.001)));
            if w[1][0] < 0.01 { for q in 0..n { self.m.poly(self.tones[2], &[at(a[q], w[0][1]), at(a[(q + 1) % n], w[0][1]), at(c, w[1][1])]) } } else { self.m.loft(self.tones[2], &a, &b, w[0][1], w[1][1]) }
        }
        for (k0, k1) in [(0.35, 0.6)] { let p = |k: f64| (prof[1][0] + (prof[2][0] - prof[1][0]) * k + 0.03, prof[1][1] + (prof[2][1] - prof[1][1]) * k); let (a, b) = (p(k0), p(k1)); self.m.loft(self.tones[3], &pts(a.0), &pts(b.0), a.1, b.1) }
        self.finial(c, z + hh - 0.1, 1.5);
    }
    /// a window on a face of a turret, its casing a flat board that may lap onto the faces beside it
    fn win_on(&mut self, g: &Fr, u: f64, z: f64, w: f64, h: f64) {
        self.win(&g.out(0.0, if self.m.near() { 0.05 } else { 0.04 }), u, z, w, h, 0);
        if self.m.near() { self.skin(g, "Trim", u - w / 2.0 - 0.1, u + w / 2.0 + 0.1, -0.02, 0.05, z - 0.12, z + h + 0.12, "flr") }
    }
    /// What goes round the house at street level, from the front gable round the turret: a porch, shops, or a glazed verandah.
    /// out and inn: its outer and inner edge in the house's measures
    #[allow(clippy::too_many_arguments)]
    fn wrap(&mut self, h: &Fr, out: &[V2], inn: &[V2], gr: u8, zf: f64, dc: f64, s: f64, i: usize, street: bool, corner: bool) {
        let (za, zi) = if gr == 2 { (G1 - 0.02, G1 + 0.04) } else { (3.28, G1 - 0.15) };
        let zb = za - 0.36;
        let grow = |p: V2, q: V2, e: f64| { let l = (p[0] - q[0]).hypot(p[1] - q[1]).max(0.1); [p[0] + (p[0] - q[0]) / l * e, p[1] + (p[1] - q[1]) / l * e] };
        let n = out.len();
        let at_h = |p: V2, z: f64| h.at(p[0], p[1], z);
        let roof = if gr == 1 { self.tones[2] } else { "Lead" };
        let e = if gr == 2 { 0.2 } else { 0.32 };
        for k in 0..n - 1 {
            let (a, b, c, d) = (out[k], out[k + 1], inn[k + 1], inn[k]);
            let (a2, b2) = (grow(a, d, e), grow(b, c, e));
            self.m.quad_uv(roof, at_h(a2, za), at_h(b2, za), at_h(c, zi), at_h(d, zi), [[0.0, 0.0], [2.0, 0.0], [2.0, 2.0], [0.0, 2.0]], [0.0; 2]);
            let (g, l) = between(h.p(a2[0], a2[1]), h.p(b2[0], b2[1]));
            self.q(&g, "Trim", 0.0, l, 0.0, za - 0.18, za);
            if self.m.near() { self.m.quad("Trim", at_h(d, za - 0.18), at_h(c, za - 0.18), at_h(b2, za - 0.18), at_h(a2, za - 0.18)) }
            if gr == 1 { self.m.quad_uv("Step", at_h(a, zf), at_h(b, zf), at_h(c, zf), at_h(d, zf), [a, b, c, d], [0.0; 2]) }
        }
        // its two ends, and the front of every stretch
        let (p, q) = (out[0], inn[0]);
        let (g, l) = between(h.p(q[0], q[1]), h.p(p[0], p[1]));
        let (g2, l2) = between(h.p(out[n - 1][0], out[n - 1][1]), h.p(inn[n - 1][0], inn[n - 1][1]));
        for (g, l, r) in [(g, l, false), (g2, l2, true)] {
            let p = |u: f64, z: f64| g.at(u, 0.0, z);
            if r { self.m.poly("Trim", &[p(0.0, za - 0.2), p(l, za - 0.2), p(l, zi), p(0.0, za)]) } else { self.m.poly("Trim", &[p(0.0, za - 0.2), p(l, za - 0.2), p(l, za), p(0.0, zi)]) }
            let (a, b) = if r { (0.0, l - 0.35) } else { (0.35, l) };
            if gr == 1 { self.q(&g, WALL[i], 0.0, l, 0.0, PAV, zf); self.rail(g.p(a, 0.0), g.p(b, 0.0), zf, 0.8) } else { self.pane(&g, a - 0.3 * (!r) as u8 as f64, b + 0.3 * r as u8 as f64, gr, i, zb, false) }
        }
        let mut run = vec![];
        for k in 0..n - 1 { run.push(between(h.p(out[k][0], out[k][1]), h.p(out[k + 1][0], out[k + 1][1]))) }
        for (k, (g, l)) in run.iter().enumerate() {
            let (g, l) = (*g, *l);
            let long = l > 2.4;
            match gr {
                1 => {
                    self.q(&g, WALL[i], 0.0, l, 0.0, PAV, zf);
                    self.skin(&g, "Trim", 0.0, l, -0.12, 0.0, zb, za - 0.1, "fk");
                    let door = if k == 0 { Some(dc - out[0][0]) } else { None };
                    let sw = 0.85;
                    let m = if long { rnd(l / 2.2).max(1) } else { 1 };
                    if self.m.mid() || k == 0 { for q in 0..=m { if q == m && k + 2 < n || !long && k % 2 == 1 { continue } let u = (l * q as f64 / m as f64).clamp(if k == 0 { 0.12 } else { 0.0 }, l - if k + 2 == n { 0.12 } else { 0.0 }); if door.is_some_and(|d| (u - d).abs() < sw) { continue } self.post(&g, u, -0.12, zf, zb + 0.02) } }
                    if let Some(d) = door {
                        for u in [d - sw - 0.08, d + sw + 0.08] { if u > 0.1 { self.post(&g, u, -0.12, zf, zb + 0.02) } }
                        self.rail(g.p(0.0, -0.1), g.p(d - sw, -0.1), zf, 0.75); self.rail(g.p(d + sw, -0.1), g.p(l, -0.1), zf, 0.75);
                        self.steps(&g, d - sw + 0.1, d + sw - 0.1, 0.0, zf, s - out[0][1] - 0.35, "Stone");
                        // a small gable over the steps
                        let f = g.out(d - sw - 0.25, 0.0);
                        self.pediment(&f, 0.0, 2.0 * sw + 0.5, 0.05, za, za + 0.85, [0.0; 2], 9, SHIN[i], WALL[i]);
                        self.roof(&f, 0.0, 2.0 * sw + 0.5, -out[0][1], 0.44, za, za + 0.85, [0.0, 0.0], self.tones[2]);
                    } else { self.rail(g.p(0.0, -0.1), g.p(l, -0.1), zf, 0.75) }
                    if self.rich() { let m = rnd(l / 0.2); for q in 0..m { let u = l * (q as f64 + 0.5) / m as f64; self.bx(&g, "Trim", u - 0.035, u + 0.035, -0.1, -0.03, zb - 0.26, zb, "bt") } self.bx(&g, "Trim", 0.0, l, -0.11, -0.02, zb - 0.32, zb - 0.26, "") }
                }
                _ => {
                    // the corner door looks across the corner; another opens to the front
                    let bend = gr == 2 && n > 4 && k == 2;
                    if long {
                        let cells = rnd(l / if gr == 2 { 3.6 } else { 2.4 }).max(1);
                        let cw = l / cells as f64;
                        for q in 0..cells {
                            let (a, b) = (cw * q as f64, cw * (q + 1) as f64);
                            let door = if k == 0 { q == cells / 2 || cells == 1 } else { gr == 2 && q == cells - 1 && cells > 1 };
                            if door {
                                let c = a + 0.72;
                                self.skin(&g, SHIN[i], a, a + 1.4, -0.3, 0.0, PAV, zb, "f");
                                self.door(&g.out(0.0, 0.02), c, 0.14, 1.0, 2.15, "Door", street);
                                self.pane(&g, a + 1.4, b, gr, i, zb, true);
                            } else { self.pane(&g, a, b, gr, i, zb, true) }
                            if gr == 2 { self.board(&g, (a + b) / 2.0, 0.02, 3.3, (cw - 0.7).min(3.4)); if q % 2 == 0 { let a = if door { a + 1.45 } else { a + 0.1 }; self.awning(&g, a, b - 0.1, 0.06, 2.93, 1.05, if q % 4 == 0 { "Awn" } else { "Awn2" }) } }
                            self.lamp(&g, a, 0.25, 2.4);
                        }
                        if gr == 3 && (k == 0 || corner) { let m = rnd(l / 2.7).max(1); for q in 0..m { let u = l * (q as f64 + 0.5) / m as f64; let o = if k == 0 { (s - out[0][1]) * 0.5 } else { continue }; self.table(g.p(u, o + 0.1), PAV, q % 2 == 0 && s > 3.5, Some(&g)) } }
                    } else if bend && l > 0.9 {
                        self.skin(&g, SHIN[i], 0.0, l, -0.3, 0.0, PAV, zb, "f");
                        self.door(&g.out(0.0, 0.02), l / 2.0, 0.14, (l - 0.3).min(1.0), 2.15, "Door", street && gr == 2);
                    } else { self.pane(&g, 0.0, l, gr, i, zb, true) }
                    self.q(&g, if gr == 2 { SHIN[i] } else { "Trim" }, 0.0, l, 0.0, zb, za - 0.1);
                    if gr == 2 { self.skin(&g, "Trim", -0.03, l + 0.03, 0.0, 0.16, za - 0.26, za - 0.02, "fu") }
                }
            }
        }
        let _ = corner;
    }
    /// a glazed stretch of a shop or a verandah between a and b
    #[allow(clippy::too_many_arguments)]
    fn pane(&mut self, g: &Fr, a: f64, b: f64, gr: u8, i: usize, zb: f64, front: bool) {
        if b - a < 0.15 { return }
        if gr == 2 { return self.display(g, a, b, -0.05, SHIN[i]) }
        self.q(g, WALL[i], a, b, 0.0, PAV, 0.68);
        self.gl(g, "Shop", a, b, -0.05, 0.68, zb);
        if self.m.mid() {
            let n = rnd((b - a) / 1.1).max(1);
            for q in 0..=n { let u = (a + (b - a) * q as f64 / n as f64).clamp(a + 0.06, b - 0.06); self.skin(g, "Trim", u - 0.06, u + 0.06, -0.05, 0.05, PAV, zb, "flr") }
            self.skin(g, "Trim", a, b, -0.05, 0.03, zb - 0.55, zb - 0.47, "f"); self.skin(g, "Trim", a, b, 0.0, 0.08, 0.62, 0.72, "ftu");
        }
        if front && b - a > 1.6 && self.m.near() { let m = rnd((b - a) / 0.5); for q in 0..m { let mut t = self.dice(g.at(a + q as f64, 0.0, 0.5)); let c = g.at(a + (b - a) * (q as f64 + 0.5) / m as f64, 0.2, 0.6); self.blob(t.of(&["Bloom", "Green2", "Leaf"]), c, 0.2, 0.36, t.f()) } self.skin(g, "Wood", a + 0.1, b - 0.1, 0.05, 0.36, 0.42, 0.68, "flru") }
    }
    /// the plot round a turret house: lawns, a path, beds, trees, pickets to the streets, a carriage house at the back
    #[allow(clippy::too_many_arguments)]
    fn estate(&mut self, f: &Fr, h: &Fr, w: f64, d: f64, s: f64, ul: f64, hw: f64, b: f64, pd: f64, round: bool, corner: bool, gr: u8, t: &mut Dice, dc: f64, sw: f64) {
        let e = 0.12;
        let st = ul + dc;
        if gr == 1 {
            self.lid(f, "Lawn", 0.2, st - sw / 2.0 - 0.45, -s + 0.05, -0.2, PAV + 0.03);
            self.lid(f, "Lawn", st + sw / 2.0 + 0.45, w - 0.2, -s + 0.05, -0.2, PAV + 0.03);
            let (a, c) = (st - sw / 2.0 - 0.4, st + sw / 2.0 + 0.4);
            self.pickets(f.p(e, -e), f.p(a, -e)); self.pickets(f.p(c, -e), f.p(w - e, -e));
            self.bed(h, 0.1, hw * 0.44, PR + 0.12, PR + 0.85, PAV + 0.03, 0.8);
            self.bed(h, dc + sw / 2.0 + 0.8, hw, pd + 0.08, pd + 0.62, PAV + 0.03, 0.6);
            self.bed(f, 0.3, a - 0.2, -0.75, -0.28, PAV + 0.03, 0.45);
            if s > 3.2 { self.tree(f.p((ul + hw * 0.12).max(1.3), -s * 0.36), 3.4, 0.8) }
        } else if s > 3.5 { let n = rnd(w / 3.0).max(2); for q in 0..n { let u = w * (q as f64 + 0.5) / n as f64; if (u - st).abs() < 1.3 || ul > 2.0 && u < ul + 0.5 { continue } self.skin(f, "Green", u - 0.8, u + 0.8, -0.5, -0.16, PAV, PAV + 0.55, "flrkt"); self.tub(f, u - 1.1, -0.34, 0.24, 0.45) } }
        else { self.tub(h, 0.5, pd + 0.6, 0.3, 0.45); if hw > 8.0 { self.tub(h, hw * 0.62, pd + 0.6, 0.3, 0.45) }
            for (k, u) in [hw * 0.24, hw * 0.86].into_iter().enumerate() { if self.m.near() { self.bench(h, u, pd + 0.55); let _ = k; } } }
        let (o0, o1) = (-s - b, -d);
        // the sides
        if corner && gr == 1 { self.pickets(f.p(w - e, -e), f.p(w - e, o0)) } else if !corner { self.boards(f.p(w - 0.06, -s), f.p(w - 0.06, o0), 1.2) }
        self.boards(f.p(0.06, o0), f.p(0.06, -s), 1.2);
        if ul > 2.0 {
            self.lid(f, "Lawn", 0.2, ul - 0.7, o0, if gr == 1 { -s + 0.06 } else { -0.2 }, PAV + 0.04);
            if gr != 1 { self.pickets(f.p(e, -e), f.p(ul - 0.6, -e)); self.pickets(f.p(e, -s), f.p(e, -e)); if ul > 3.0 { self.tree(f.p(ul * 0.45, -s * 0.5), 4.2, 1.2) } }
            self.bed(f, 0.25, 0.85, o0 + 0.5, -s - 0.5, PAV + 0.04, 0.7);
            if ul > 3.4 { let n = rnd(b / 5.0).max(1); for q in 0..n { self.tree(f.p(ul * 0.45, -s - b * (q as f64 + 0.5) / n as f64), t.u(4.8, 7.0), (ul * 0.3).min(1.9)) } }
        }
        if round && corner { self.bed(h, hw + pd + 0.02, hw + pd + 0.25, -b * 0.6, -1.0, PAV, 0.4) }
        // behind
        let deep = o0 - o1;
        self.boards(f.p(0.05, o1 + 0.06), f.p(0.05, o0), 1.5);
        self.boards(f.p(w, o1 + 0.06), f.p(0.0, o1 + 0.06), 1.5);
        self.boards(f.p(w - 0.05, o0), f.p(w - 0.05, o1 + 0.06), 1.5);
        if deep < 1.8 { return }
        self.lid(f, "Lawn", 0.15, w - 0.15, o1 + 0.15, o0 - 1.5, PAV + 0.03);
        if deep > 5.6 && w > 11.0 {
            // a carriage house with a gable, a drive to it
            let (cw, cd) = (4.6, (deep - 2.2).min(4.6));
            let i = (self.hue + 1) % 4;
            let g = f.out(w - cw - 0.5, o1 + 0.3 + cd);
            let (z, zr) = (2.9, 5.0);
            self.skin(&g, WALL[i], 0.0, cw, -cd, 0.0, 0.0, z, "flrk");
            let k = g.back(cw, cd);
            for q in [g, k] { self.m.poly(SHIN[i], &[q.at(0.0, 0.0, z), q.at(cw, 0.0, z), q.at(cw / 2.0, 0.0, zr)]) }
            self.roof(&g, 0.0, cw, -cd - 0.2, 0.35, z, zr, [0.2, 0.2], "Roof2");
            self.barge(&g, 0.0, cw, 0.4, z, zr, [0.2; 2], 0.28, "Trim");
            for q in [-1.0, 1.0] { let c = cw / 2.0 + q * 0.75; self.skin(&g, "Trim", c - 0.8, c + 0.8, 0.0, 0.05, 0.08, 2.5, "flr"); self.q(&g, "Door", c - 0.66, c + 0.66, 0.09, 0.1, 2.36) }
            self.win(&g, cw / 2.0, z + 0.4, 0.7, 0.8, 0);
            self.lid(f, "Path", w - cw - 0.3, w - 0.7, o1 + 0.3 + cd, o0 - 0.4, PAV + 0.05);
        }
        let n = rnd((w - 5.0) / 5.0).max(1);
        for q in 0..n { let r = (deep * 0.32).min(1.9); self.tree(f.p((w - if deep > 5.6 && w > 11.0 { 5.4 } else { 0.0 }) * (q as f64 + 0.5) / n as f64, o1 + deep * 0.42), t.u(4.4, 6.6).min(deep * 1.4), r) }
        self.bed(f, 0.3, w * 0.5, o1 + 0.2, o1 + 0.75, PAV + 0.03, 0.7);
    }
}
