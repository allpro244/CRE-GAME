//! GARDEN STEPS, after Via Verde, the Bronx (Dattner and Grimshaw, 2012): shops in a podium, a planted deck on it, homes
//! that climb behind it in a stair of gardens. Everything stands on one grid of bays (about 3.9 m); a step is whole bays
//! wide and whole window groups high. Bays come in three kinds: a tall timber frame, a balcony, a calm flat bay. The
//! stepped front plays the first two; sheer sides and the back are mostly calm.
use crate::mesh::*;
use crate::{Board, Info, Lot};
use std::f64::consts::PI;

const FL: f64 = 3.55;
const EDGE: f64 = 0.5;
const GH: f64 = 4.3; // the podium
const REC: f64 = 0.3; // how deep glass sits
const BELT: f64 = 0.22;
const BB: f64 = 0.32;
const PAR: f64 = 0.62;
const BED: f64 = 1.5;
const CP: f64 = 0.6; // corner pier
const PW: f64 = 0.36; // pier
const CH: f64 = 2.0; // the cut corner
type Cell = (i32, i32);
type Rect4 = (i32, i32, i32, i32); // i0, i1, j0, j1
/// along, outward: south, east, north, west
const DIRS: [([i32; 2], [i32; 2]); 4] = [([1, 0], [0, -1]), ([0, 1], [1, 0]), ([-1, 0], [0, 1]), ([0, -1], [-1, 0])];
/// Chance for one piece, seeded by where it stands: a piece that one level of detail leaves out never moves another.
struct Dice(u64);
impl Dice {
    fn at(p: V3) -> Dice { let mut d = Dice(p.iter().fold(4, |h, v| (h ^ ((v * 50.0).round() as i64 as u64)).wrapping_mul(0x0000_0100_0000_01b3).rotate_left(23))); d.f(); d }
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
const BUSH: [V2; 3] = [[0.92, 0.0], [1.04, 0.42], [0.58, 0.88]];

fn rnd_i(x: f64) -> i32 { round_even(x) as i32 }
fn bays(l: f64) -> i32 { if l < 13.65 { rnd_i(l / 3.9).max(2) } else { 2 * rnd_i(l / 7.8) } }
fn spread(a: i32, b: i32, n: i32) -> Vec<i32> { (0..n).map(|k| rnd_i(a as f64 + ((b - a) * k) as f64 / (n - 1).max(1) as f64)).collect() }

/// A wall in its own measures: u along it, o out of it, z up.
#[derive(Clone, Copy)]
struct Wall { a: V2, d: V2, o: V2 }
impl Wall {
    fn new(a: V2, d: V2) -> Wall { Wall { a, d, o: [d[1], -d[0]] } }
    fn at(&self, u: f64, o: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o, z] }
}
/// A straight stretch of wall at one level.
struct Line { di: usize, lv: i32, run: Vec<Cell> }
#[derive(Clone, Copy, PartialEq)]
enum Theme { Veg, Lawn, Court, Orchard }

struct B<'a> {
    m: &'a mut Mesh, info: Info, ways: Vec<(u8, V2)>,
    w: f64, d: f64, sh: u8, gr: u8,
    x0: f64, y0: f64, x1: f64, y1: f64, nx: i32, ny: i32, px: f64, py: f64,
    k: i32, tf: Vec<i32>, z: Vec<f64>, h: Vec<i32>,
    house: Vec<Rect4>, sheds: Vec<Rect4>, step: Option<Rect4>,
    calm: Vec<(usize, i32, i32, i32)>, greenh: Vec<(i32, i32, i32, i32)>,
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut b = B::plan(m, lot);
    for s in ["Green", "Green2", "Bloom"] { b.m.soft.push(s.into()) }
    let lines = b.lines();
    for l in &lines { b.wall(l) }
    for l in &lines { b.beds(l) }
    for lv in 0..=b.k {
        for q in b.rects(lv) {
            let yard = b.sh == 2 && lv == 0 && q.3 - q.2 > 1 && ((q.0 > 0 && q.1 < b.nx) || b.nx <= 3);
            let t = if lv == 0 { if yard { Theme::Court } else { Theme::Lawn } } else { b.theme(lv) };
            b.garden(q, lv, t);
        }
    }
    if let Some(s) = b.step { b.court_step(s) }
    for q in b.house.clone() { b.gable(q, b.sh == 3) }
    for q in b.sheds.clone() { b.shed(q) }
    b.ground();
    b.ways.sort_by_key(|w| w.0);
    b.info.doors = b.ways.iter().map(|w| w.1).collect();
    b.info.area = b.area();
    b.info.pave = 0.08;
    b.info.eaves = b.z[b.k as usize + 1];
    b.info
}

impl<'a> B<'a> {
    // ---------------------------------------------------------------- the massing: levels per bay
    fn plan(m: &'a mut Mesh, lot: Lot) -> B<'a> {
        let (w, d, n, sh) = (lot.w, lot.d, lot.floors as i32, lot.shape);
        let (x0, y0, x1, y1) = (-w / 2.0 + EDGE, -d / 2.0 + EDGE, w / 2.0 - EDGE, d / 2.0 - EDGE);
        let (nx, ny) = (bays(x1 - x0), bays(y1 - y0));
        let k = (n / 2).max(1);
        // storeys of each tier above the ground floor (then the one storey roof house)
        let mut tf: Vec<i32> = if sh == 1 {
            match k { 1 => vec![1], 2 => vec![1, 3], _ => { let mut t = vec![1, 2, 3]; t.resize(k as usize, 2); t } }
        } else { vec![2; k as usize] };
        if n % 2 == 1 && n > 3 { // an odd floor makes one tier taller
            let s = (sh == 1) as usize;
            let low = *tf[s..].iter().min().unwrap();
            let i = s + tf[s..].iter().position(|t| *t == low).unwrap();
            tf[i] += 1;
        }
        if sh == 3 && ny <= 5 && tf[k as usize - 1] > 1 { tf[k as usize - 1] -= 1 } // a shallow lot has less room to step back, so it climbs a storey less
        let mut z = vec![GH];
        for f in &tf { z.push(z[z.len() - 1] + FL * *f as f64) }
        z.push(z[z.len() - 1] + 3.2);
        let mut b = B {
            m, info: Info::default(), ways: vec![], w, d, sh, gr: lot.ground, x0, y0, x1, y1, nx, ny, px: (x1 - x0) / nx as f64, py: (y1 - y0) / ny as f64,
            k, tf, z, h: vec![0; (nx * ny) as usize], house: vec![], sheds: vec![], step: None, calm: vec![], greenh: vec![],
        };
        b.mass();
        b
    }
    fn xx(&self, i: i32) -> f64 { self.x0 + i as f64 * self.px }
    fn yy(&self, j: i32) -> f64 { self.y0 + j as f64 * self.py }
    /// levels at a bay; -1 outside the building
    fn hh(&self, i: i32, j: i32) -> i32 { if i >= 0 && i < self.nx && j >= 0 && j < self.ny { self.h[(i * self.ny + j) as usize] } else { -1 } }
    fn in_step(&self, i: i32, j: i32) -> bool { self.step.is_some_and(|s| i >= s.0 && i < s.1 && j >= s.2 && j < s.3) }
    fn raise(&mut self, q: Rect4, lv: i32) {
        for i in q.0.max(0)..q.1.min(self.nx) { for j in q.2.max(0)..q.3.min(self.ny) { let e = &mut self.h[(i * self.ny + j) as usize]; *e = (*e).max(lv) } }
    }
    fn mass(&mut self) {
        let (nx, ny, k) = (self.nx, self.ny, self.k);
        if self.sh == 1 {
            // the climb turns a corner at every tier: a deep terrace on one street, sheer on the other, then the other way
            // round; the north west corner never moves
            let mut cur = [nx, ny];
            let low = [if nx < 5 { 2 } else { 3 }, if ny < 5 { 2 } else { 3 }];
            let deep = [nx, ny].map(|n| if n < 5 { 1 } else { rnd_i(n as f64 * 0.28).max(2) });
            let mut turn = 1usize;
            let mut step = |cur: &mut [i32; 2], house: bool| {
                for t in [turn, 1 - turn] {
                    let c = if !house { deep[t].min(cur[t] - low[t]) } else { (cur[t] / 3).max(1).min(cur[t] - low[t].min(2)) };
                    if c > 0 { cur[t] -= c; turn = 1 - t; return }
                }
            };
            for q in 0..k { step(&mut cur, false); self.raise((0, cur[0], ny - cur[1], ny), q + 1) }
            step(&mut cur, true);
            if cur[0] * cur[1] > 28 { step(&mut cur, true) } // a broad one steps back on both streets, so its roof stays a house's
            let j0 = ny - cur[1];
            self.raise((0, cur[0], j0, ny), k + 1);
            // a deep roof is two slopes with a band of windows between them: the last step of the climb
            self.sheds = if cur[1] < 4 { vec![(0, cur[0], j0, ny)] } else { let m = j0 + cur[1] / 2; vec![(0, cur[0], j0, m), (0, cur[0], m, ny)] };
        } else if self.sh == 2 {
            let w = if nx < 3 { 1 } else if nx < 9 { 2 } else { 3 };
            let nd = (ny - 1).min(if ny < 8 { 2 } else { 3 });
            let a0 = (ny > 4) as i32;
            let (lo, hi) = ((k - 2).max(1), (k - 1).max(1));
            if nx <= 3 && ny > 5 {
                // a thin lot: a low front house and a tall back house with the garden court between them
                let f = rnd_i((ny - 1) as f64 * 0.3).max(2);
                let g = rnd_i((ny - 1) as f64 * 0.25).max(2);
                self.raise((0, nx, 1, 1 + f), lo);
                self.raise((0, nx, 1 + f + g, ny), hi);
                self.raise((0, nx, ny - ((ny - 1 - f - g).div_euclid(2) + 1).max(2), ny), k);
                self.house = vec![(0, nx, ny - 2, ny)];
            } else if nx <= 3 {
                self.raise((0, w, a0, ny), hi); self.raise((0, nx, ny - nd, ny), hi); self.raise((0, w, ny - nd, ny), k);
                self.house = vec![(0, w, ny - nd.min(2), ny)];
            } else {
                self.raise((nx - w, nx, a0, ny), lo); self.raise((0, w, a0, ny), lo);
                if ny >= 8 { self.raise((0, w, ny - nd - 2, ny), hi) }
                self.raise((0, nx, ny - nd, ny), hi); self.raise((0, nx - w, ny - nd, ny), k);
                self.house = vec![(0, w, ny - nd.min(2), ny)];
                let dc = ny - nd - 1;
                // the inner end of the court is one storey up
                if dc >= 2 && self.tf[0] >= 2 && nx - w > w { self.step = Some((w, nx - w, ny - nd - if dc >= 4 { 2 } else { 1 }, ny - nd)) }
            }
        } else {
            let b = if ny >= 6 { spread(1, ny - 4, k) } else if ny == 5 { spread(1, 2, k) } else { spread(0, (ny - 3).max(0), k) };
            for q in 0..k { self.raise((0, nx, b[q as usize], ny), q + 1) }
            if nx <= 3 { self.house = vec![(0, nx, ny - 2, ny)] }
            else if nx < 9 { self.house = (0..nx - 1).step_by(2).map(|i| (i, i + 2, ny - 2, ny)).collect() }
            else {
                let m = (nx + 1) / 5;
                let gap = nx - 4 * m;
                let mut s = 0;
                for q in 0..m {
                    self.house.push((s, s + 2, ny - 2, ny)); self.house.push((s + 2, s + 4, ny - 2, ny));
                    s += 4 + if m > 1 { gap * (q + 1) / (m - 1) - gap * q / (m - 1) } else { 0 };
                }
            }
        }
        for q in self.house.clone() { self.raise(q, k + 1) }
        // a greenhouse leans on the wall above a vegetable terrace, one bay wide
        for lv in 1..=k {
            for (i0, i1, j0, j1) in self.rects(lv) {
                if self.theme(lv) == Theme::Veg && i1 - i0 >= 4 && j1 - j0 >= 2 && (i0..i1).all(|i| self.hh(i, j1) > lv) {
                    let ib = (i0 + 2..i1 - 1).filter(|i| nx >= 9 && i % 5 == 4).max().unwrap_or(i1 - 2);
                    self.greenh.push((lv, i0, j0, ib));
                    self.calm.push((0, lv + 1, ib, j1));
                }
            }
        }
    }
    fn theme(&self, lv: i32) -> Theme { if lv == self.k && self.sh != 1 { Theme::Orchard } else if lv % 2 == 0 { Theme::Veg } else { Theme::Lawn } }
    /// the flat roofs at this level as whole bay rectangles
    fn rects(&self, lv: i32) -> Vec<Rect4> {
        let mut used: Vec<bool> = (0..self.nx * self.ny).map(|t| self.in_step(t / self.ny, t % self.ny)).collect();
        let mut out = vec![];
        let at = |i: i32, j: i32| (i * self.ny + j) as usize;
        for j in 0..self.ny {
            let mut i = 0;
            while i < self.nx {
                let free = |used: &[bool], i: i32, j: i32| self.hh(i, j) == lv && !used[at(i, j)];
                if !free(&used, i, j) { i += 1; continue }
                let mut i1 = i;
                while i1 < self.nx && free(&used, i1, j) { i1 += 1 }
                let mut j1 = j + 1;
                while j1 < self.ny && (i..i1).all(|q| free(&used, q, j1)) { j1 += 1 }
                for q in i..i1 { for r in j..j1 { used[at(q, r)] = true } }
                out.push((i, i1, j, j1));
                i = i1;
            }
        }
        out
    }
    fn area(&self) -> f64 {
        let (nx, ny, cell) = (self.nx as f64, self.ny as f64, self.px * self.py);
        let mut a = nx * ny * cell - (nx * self.px + ny * self.py) * self.rg() + self.step.map_or(0, |s| (s.1 - s.0) * (s.3 - s.2)) as f64 * cell;
        for h in &self.h { a += cell * (1..=*h).map(|l| if l <= self.k { self.tf[l as usize - 1] } else { 1 }).sum::<i32>() as f64 }
        a
    }
    // ---------------------------------------------------------------- drawing on a wall
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, w.at((u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [w.d[0], w.d[1], 0.0], [-w.o[0], -w.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    /// The same with its back against the wall left out: the usual one.
    #[allow(clippy::too_many_arguments)]
    fn b(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64) { self.bx(w, mat, u0, u1, o0, o1, z0, z1, "k") }
    #[allow(clippy::too_many_arguments)]
    fn q(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [0.0; 2])
    }
    #[allow(clippy::too_many_arguments)]
    fn gl(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64, top: f64) {
        let e = if z0 >= GH - 0.01 { GH } else { 0.0 };
        let l = (self.x1 - self.x0).max(self.y1 - self.y0);
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[u0, z0 - e], [u1, z0 - e], [u1, z1 - e], [u0, z1 - e]], [l, top - e])
    }
    /// The four inner sides of a pocket pushed `dp` into the wall between a and b.
    #[allow(clippy::too_many_arguments)]
    fn jamb(&mut self, w: &Wall, mat: &str, a: f64, b: f64, o: f64, dp: f64, z0: f64, z1: f64, sill: &str) {
        let i = o - dp;
        let mut q = |m: &str, p: [V3; 4]| self.m.quad(m, p[0], p[1], p[2], p[3]);
        q(mat, [w.at(a, o, z0), w.at(a, i, z0), w.at(a, i, z1), w.at(a, o, z1)]);
        q(mat, [w.at(b, i, z0), w.at(b, o, z0), w.at(b, o, z1), w.at(b, i, z1)]);
        q(sill, [w.at(a, o, z0), w.at(b, o, z0), w.at(b, i, z0), w.at(a, i, z0)]);
        q(mat, [w.at(a, i, z1), w.at(b, i, z1), w.at(b, o, z1), w.at(a, o, z1)]);
    }
    // ---------------------------------------------------------------- the three bays
    /// A flat pale panel: one flush window to a floor with a strip in the second tone beside it, stacked in line.
    #[allow(clippy::too_many_arguments)]
    fn calm_bay(&mut self, w: &Wall, u: f64, p: f64, z0: f64, z1: f64, nf: i32, first: i32) {
        let (zb, zt, ww, st) = (z0 + BELT, z1 - BELT, (p * 0.48).min(2.0), (p * 0.14).min(0.55));
        let (a, r) = (u + (p - ww + st) / 2.0, 0.16);
        let (b, mut y, near, far) = (a + ww, zb, self.m.near(), self.m.l == 2);
        if !far { self.q(w, "Wall", u, a, 0.0, zb, zt); self.q(w, "Wall", b, u + p, 0.0, zb, zt) }
        for f in 0..nf {
            let zf = z0 + (z1 - z0) * f as f64 / nf as f64;
            let (s, t) = (zf + 0.92, (zf + 2.7).min(zt - 0.12));
            if f > 0 { self.joint(w, u, u + p, zf) }
            if f < first { continue }
            if far { self.gl(w, "Glass", a - 0.1, b - 0.05, 0.06, s + 0.15, t - 0.1, z1); continue }
            self.q(w, "Wall", a, b, 0.0, y, s); y = t;
            self.jamb(w, "Trim", a, b, 0.0, r, s, t, "Trim");
            self.gl(w, "Glass", a, b, -r, s, t, z1);
            if !near { self.q(w, "Panel", a - st, a - 0.04, 0.05, s, t); self.q(w, "Trim", a - st, b, 0.07, s - 0.12, s); continue }
            self.bx(w, "Panel", a - st, a - 0.04, 0.0, 0.05, s, t, "k");
            let m = a + ww * 0.34;
            self.bx(w, "Dark", m - 0.04, m + 0.04, -r, -r + 0.08, s, t, "kbt");
            self.b(w, "Trim", a - st - 0.04, b + 0.08, 0.0, 0.1, s - 0.12, s);
        }
        if !far { self.q(w, "Wall", a, b, 0.0, y, zt) }
    }
    /// The thin joint between panels at a floor, seen only close up.
    fn joint(&mut self, w: &Wall, u0: f64, u1: f64, z: f64) {
        if !self.m.near() { return }
        self.m.fine = true;
        self.q(w, "Panel", u0, u1, 0.025, z - 0.025, z + 0.025);
        self.m.fine = false;
    }
    /// A deep window box as tall as the group: a timber frame that stands half a metre out of the wall.
    fn box_bay(&mut self, w: &Wall, di: usize, u: f64, p: f64, z0: f64, z1: f64, nf: i32) {
        let (e, pr) = (0.56, 0.52);
        let (a, b, zb, zt) = (u + e, u + p - e, z0 + BELT, z1 - BELT);
        let floor = |f: i32| z0 + (z1 - z0) * f as f64 / nf as f64;
        if self.m.l == 2 { // the frame itself, standing on the wall instead of let into it
            let pr = pr + 0.14;
            let (tb, tf) = (zt + 0.03, zt - 0.13); // under the canopy, which slopes to the front
            self.m.quad("Timber", w.at(a, 0.0, zb), w.at(a, pr, zb), w.at(a, pr, tf), w.at(a, 0.0, tb));
            self.m.quad("Timber", w.at(b, pr, zb), w.at(b, 0.0, zb), w.at(b, 0.0, tb), w.at(b, pr, tf));
            let k = 0.32; // the inner sides splay: as much timber shows as in the deeper pocket seen near
            self.m.quad("Timber", w.at(a, pr, zb), w.at(a + k, 0.0, zb), w.at(a + k, 0.0, tb), w.at(a, pr, tf));
            self.m.quad("Timber", w.at(b - k, 0.0, zb), w.at(b, pr, zb), w.at(b, pr, tf), w.at(b - k, 0.0, tb));
            self.lean(w, "Timber", a - 0.06, b + 0.06, [pr + 0.16, zt - 0.17], [0.0, zt + 0.03]); self.lid(w, "Timber", a, b, 0.0, pr, zb + 0.14);
            let (a, b) = if di % 2 == 0 { (a + k, b - 0.2) } else { (a + 0.2, b - k) };
            self.gl(w, "Glass", a, b, 0.05, zb + 0.35, zt - 0.17, z1);
            for f in 1..nf { self.q(w, "Panel", a, b, 0.12, floor(f) - 0.3, floor(f) + 0.62) }
            return;
        }
        self.q(w, "Wall", u, a, 0.0, zb, zt); self.q(w, "Wall", b, u + p, 0.0, zb, zt);
        if self.m.l == 1 {
            self.bx(w, "Timber", a, a + 0.17, -REC, pr, zb, zt, "kbt"); self.bx(w, "Timber", b - 0.17, b, -REC, pr, zb, zt, "kbt");
            self.skin(w, "Timber", a - 0.06, b + 0.06, 0.0, pr + 0.16, zt - 0.17, zt + 0.03, "ft"); self.skin(w, "Timber", a, b, -REC, pr, zb - 0.04, zb + 0.16, "ft");
            self.gl(w, "Glass", a + 0.17, b - 0.17, -REC, zb + 0.16, zt - 0.1, z1);
            for f in 1..nf { self.skin(w, "Panel", a + 0.17, b - 0.17, -REC, -0.04, floor(f) - 0.42, floor(f) + 0.5, "ft") }
            return;
        }
        self.bx(w, "Timber", a, a + 0.17, -REC, pr, zb, zt, "kbt"); self.bx(w, "Timber", b - 0.17, b, -REC, pr, zb, zt, "kbt");
        self.b(w, "Timber", a - 0.06, b + 0.06, -REC, pr + 0.16, zt - 0.17, zt + 0.03); self.b(w, "Timber", a, b, -REC, pr, zb - 0.04, zb + 0.16);
        self.gl(w, "Glass", a + 0.17, b - 0.17, -REC, zb + 0.16, zt - 0.17, z1);
        let m = a + 0.17 + (b - a - 0.34) * 0.36;
        self.bx(w, "Dark", m - 0.04, m + 0.04, -REC, -REC + 0.14, zb + 0.16, zt - 0.17, "kbt");
        for f in 1..nf {
            let zf = floor(f);
            self.bx(w, "Panel", a + 0.17, b - 0.17, -REC, -0.04, zf - 0.42, zf + 0.5, "klr");
            self.joint(w, u, a, zf); self.joint(w, b, u + p, zf);
        }
    }
    /// A second tone panel beside a tall glass door, a balcony for every home, now and then with plants along its edge.
    #[allow(clippy::too_many_arguments)]
    fn balcony_bay(&mut self, w: &Wall, u: f64, p: f64, z0: f64, z1: f64, nf: i32, terr: bool, hand: bool, reach: V2) {
        let (e, pw, zb, zt) = (0.42, 0.95, z0 + BELT, z1 - BELT);
        let (a, b) = if hand { (u + e + pw, u + p - e) } else { (u + e, u + p - e - pw) };
        let (p0, p1) = if hand { (u + e, a) } else { (b, u + p - e) };
        let (c, d, l) = (u + reach[0], u + p - reach[1], self.m.l);
        if l == 2 { self.gl(w, "Glass", a + 0.12, b - 0.12, 0.08, zb, zt, z1); self.q(w, "Panel", p0, p1, 0.08, zb, zt) }
        else {
            self.q(w, "Wall", u, u + e, 0.0, zb, zt); self.q(w, "Wall", u + p - e, u + p, 0.0, zb, zt);
            self.pocket(w, u + e, u + p - e, zb, zt);
            if l == 0 {
                self.bx(w, "Panel", p0, p1, -REC, -0.05, zb, zt, "kbt");
                for s in 1..3 { let c = p0 + pw * s as f64 / 3.0; self.bx(w, "Panel", c - 0.03, c + 0.03, -0.05, 0.02, zb, zt, "kbt") }
            } else { self.q(w, "Panel", p0, p1, -0.05, zb, zt) }
            let (g0, g1) = if l == 0 { (a, b) } else if hand { (a - 0.35, b) } else { (a, b + 0.35) }; // runs on behind the panel
            self.gl(w, "Glass", g0, g1, -REC, zb, zt, z1);
            let m = a + (b - a) * 0.5;
            self.bx(w, "Dark", m - 0.04, m + 0.04, -REC, -REC + 0.12, zb, zt, "kbt");
        }
        for f in 0..nf {
            let zf = z0 + (z1 - z0) * f as f64 / nf as f64;
            let ze = z0 + (z1 - z0) * (f + 1) as f64 / nf as f64;
            if f < nf - 1 && l < 2 { self.bx(w, "Wall", a, b, -REC, 0.0, zf + 2.62, ze + 0.04, "klr") }
            if f > 0 { self.joint(w, u, u + e, zf); self.joint(w, u + p - e, u + p, zf) }
            if f == 0 && terr { continue }
            let (h0, h1) = (zf + 0.1, zf + 1.12);
            let mut t = Dice::at(w.at(u, 0.0, zf));
            if l < 2 && t.f() < 0.4 { // a trough of plants hangs inside the front
                let l = (d - c) * t.u(0.6, 0.95);
                let s = c + 0.1 + (d - c - 0.2 - l) * t.f();
                let (p, q, hh, mat) = (w.at(s + 0.05, 0.72, h1 - 0.04), w.at(s + l - 0.05, 0.72, h1 - 0.04), t.u(0.28, 0.46), t.of(&["Green", "Green2", "Green2", "Bloom"]));
                if self.m.near() { self.bx(w, "Wood", s, s + l, 0.6, 0.83, h1 - 0.3, h1 - 0.02, "b"); self.drift(p, q, 0.2, hh, mat) }
                else { self.skin(w, mat, s, s + l, 0.52, 0.92, h1, h1 + hh * 0.9, "ft") }
            }
            match l {
                0 => {
                    self.bx(w, "Trim", c, d, 0.0, 0.92, zf - 0.12, zf + 0.10, "kt"); self.lid(w, "Paving", c, d, 0.0, 0.92, zf + 0.10);
                    self.bx(w, "Balc", c, d, 0.84, 0.92, h0, h1, "b");
                    for q in [c, d - 0.08] { self.bx(w, "Balc", q, q + 0.08, 0.0, 0.84, h0, h1, "fkb") }
                    self.bx(w, "Dark", c - 0.02, d + 0.02, 0.82, 0.94, h1 + 0.03, h1 + 0.08, "b");
                }
                1 => {
                    self.skin(w, "Trim", c, d, 0.0, 0.92, zf - 0.12, zf + 0.10, "flr"); self.lid(w, "Paving", c, d, 0.0, 0.92, zf + 0.1);
                    self.skin(w, "Balc", c, d, 0.0, 0.92, h0, h1, "flr"); self.skin(w, "Balc", d, c, 0.0, 0.92, h0, h1, "flr"); // a sheet with two sides
                    self.lid(w, "Dark", c - 0.02, d + 0.02, 0.8, 0.95, h1 + 0.03);
                }
                _ => { let h1 = h1 - 0.12; self.skin(w, "Balc", c, d, 0.0, 0.92, zf - 0.12, h1, "flr"); self.lid(w, "BalcF", c, d, 0.0, 0.92, h1) } // closed, its lid as dark as the floor in it
            }
        }
    }
    /// The two sides of an opening, as deep as the glass sits.
    fn pocket(&mut self, w: &Wall, a: f64, b: f64, z0: f64, z1: f64) {
        self.m.quad("Wall", w.at(a, 0.0, z0), w.at(a, -REC, z0), w.at(a, -REC, z1), w.at(a, 0.0, z1));
        self.m.quad("Wall", w.at(b, -REC, z0), w.at(b, 0.0, z0), w.at(b, 0.0, z1), w.at(b, -REC, z1));
    }
    /// Only the named faces of a box, whatever its size: front, left, right, top. For the levels seen from afar.
    #[allow(clippy::too_many_arguments)]
    fn skin(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, faces: &str) {
        for f in faces.chars() {
            match f {
                'f' => self.q(w, mat, u0, u1, o1, z0, z1),
                'l' => self.m.quad(mat, w.at(u0, o0, z0), w.at(u0, o1, z0), w.at(u0, o1, z1), w.at(u0, o0, z1)),
                'r' => self.m.quad(mat, w.at(u1, o1, z0), w.at(u1, o0, z0), w.at(u1, o0, z1), w.at(u1, o1, z1)),
                _ => self.lid(w, mat, u0, u1, o0, o1, z1),
            }
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn lid(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z: f64) { let p = [w.at(u0, o1, z), w.at(u1, o1, z), w.at(u1, o0, z), w.at(u0, o0, z)]; self.m.quad_uv(mat, p[0], p[1], p[2], p[3], p.map(|q| [q[0], q[1]]), [0.0; 2]) }
    // ---------------------------------------------------------------- the walls
    fn lines(&self) -> Vec<Line> {
        let mut out = vec![];
        for (di, (d, o)) in DIRS.iter().enumerate() {
            let (n, m) = if d[0] != 0 { (self.nx, self.ny) } else { (self.ny, self.nx) };
            for line in 0..m {
                for lv in 0..self.k + 2 {
                    let mut run: Vec<Cell> = vec![];
                    for t in 0..=n {
                        let s = if d[0] + d[1] > 0 { t } else { n - 1 - t };
                        let (i, j) = if d[0] != 0 { (s, line) } else { (line, s) };
                        let ok = t < n && self.hh(i, j) >= lv && self.hh(i + o[0], j + o[1]) < lv;
                        if ok { run.push((i, j)) } else if !run.is_empty() { out.push(Line { di, lv, run: std::mem::take(&mut run) }) }
                    }
                }
            }
        }
        out
    }
    /// What happens at each end of a stretch: 1 outer corner, -1 inner corner, 0 the wall just goes on.
    fn ends(&self, l: &Line) -> (i32, i32) {
        let (d, o) = DIRS[l.di];
        let f = |(i, j): Cell, s: i32| {
            let p = (i + d[0] * s, j + d[1] * s);
            if self.hh(p.0, p.1) < l.lv { 1 } else if self.hh(p.0 + o[0], p.1 + o[1]) >= l.lv { -1 } else { 0 }
        };
        (f(l.run[0], -1), f(l.run[l.run.len() - 1], 1))
    }
    fn wall_of(&self, l: &Line) -> (Wall, f64) {
        let (d, o) = DIRS[l.di];
        let (i, j) = l.run[0];
        let x = if d[0] != 0 { self.xx(i + (d[0] < 0) as i32) } else { self.xx(i + (o[0] > 0) as i32) };
        let y = if d[1] != 0 { self.yy(j + (d[1] < 0) as i32) } else { self.yy(j + (o[1] > 0) as i32) };
        (Wall::new([x, y], [d[0] as f64, d[1] as f64]), if d[0] != 0 { self.px } else { self.py })
    }
    fn wall(&mut self, l: &Line) {
        let (d, o) = DIRS[l.di];
        let (w, p) = self.wall_of(l);
        let (n, di, lv) = (l.run.len(), l.di, l.lv);
        let (e0, e1) = self.ends(l);
        let z1 = self.z[lv as usize];
        let z0 = if lv > 0 { self.z[lv as usize - 1] } else { 0.0 };
        let (b1, up) = if lv == 0 { (BB, PAR) } else { (BELT, 0.2) };
        // bands: full height on the base only; a low kerb with a rail behind it on every terrace; a thin floor line where the wall simply goes on
        let kinds: Vec<u8> = l.run.iter().map(|c| if self.hh(c.0, c.1) > lv { 0 } else if lv == self.k + 1 { 1 } else { 2 }).collect();
        for (s, t, kd) in groups(&kinds) {
            let (l0, l1) = (if s == 0 { e0 } else { 0 }, if t == n { e1 } else { 0 });
            let (sp, tp) = (s as f64 * p, t as f64 * p);
            let (u0, u1) = trimmed(di, sp, tp, l0, l1, 0.12, 0.3);
            match kd {
                0 | 1 if self.m.l == 2 => self.belt(&w, sp, tp, l0, l1, z1 - b1, z1 + if kd == 0 { BELT } else { 0.1 }),
                0 => self.band(&w, u0, u1, 0.12, z1 - b1, z1 + BELT, l0, l1),
                1 => self.band(&w, u0, u1, 0.12, z1 - b1, z1 + 0.1, l0, l1),
                _ if self.m.l == 2 => {
                    let zt = z1 + up + 0.12;
                    let (u0, u1) = trimmed(di, sp, tp, l0, l1, 0.2, 0.36);
                    self.q(&w, "Trim", u0, u1, 0.18, z1 - b1, zt); self.lid(&w, "TrimF", u0, u1, -0.38, 0.18, zt); // the lid darker by its rail
                    for (u, ok, side) in [(u0, l0 > 0, "l"), (u1, l1 > 0, "r")] { if ok && di % 2 == 0 { self.skin(&w, "Trim", u, u, -0.38, 0.18, z1 - b1, zt, side) } }
                    for (u, ok) in [(sp + 0.24, s > 0), (tp - 0.24, t < n)] { if ok { self.skin(&w, "Trim", u - 0.24, u + 0.24, -0.4, 0.24, z1 + up, z1 + up + if lv == 0 { 0.42 } else { 0.95 }, "flrt") } }
                    self.spill(&w, sp + if l0 != 0 { 0.9 } else { 0.5 }, tp - if l1 != 0 { 0.9 } else { 0.5 }, zt);
                }
                _ => {
                    if self.m.near() { self.bx(&w, "Trim", u0, u1, -0.3, 0.12, z1 - b1, z1 + up, "t") } else { self.band(&w, u0, u1, 0.12, z1 - b1, z1 + up, l0, l1) }
                    if lv == 0 && self.m.near() { // the base's parapet is cast in lengths of a bay
                        self.m.fine = true;
                        for q in s..=t { self.q(&w, "Base", q as f64 * p - 0.02, q as f64 * p + 0.02, 0.145, z1 - b1 + 0.03, z1 + up) }
                        self.m.fine = false;
                    }
                    let (u0, u1) = trimmed(di, sp, tp, l0, l1, 0.2, 0.36);
                    self.bx(&w, "Trim", u0, u1, -0.36, 0.2, z1 + up, z1 + up + 0.12, if self.m.near() { "" } else { "b" });
                    if lv > 0 { self.rail(&w, di, sp, tp, l0, l1, z1) }
                    for (u, ok) in [(sp + 0.24, s > 0), (tp - 0.24, t < n)] { // the band ends in a small pier where it meets a sheer wall
                        if ok { self.bx(&w, "Trim", u - 0.24, u + 0.24, -0.4, 0.24, z1 - b1 - 0.04, z1 + up + if lv == 0 { 0.42 } else { 0.95 }, "") }
                    }
                    self.spill(&w, sp + if l0 != 0 { 0.9 } else { 0.5 }, tp - if l1 != 0 { 0.9 } else { 0.5 }, z1 + up + 0.12);
                }
            }
        }
        if lv == 0 { return }
        let inside = |i: i32, j: i32| i >= 0 && i < self.nx && j >= 0 && j < self.ny;
        let nb: Vec<bool> = l.run.iter().map(|c| { let (i, j) = (c.0 + o[0], c.1 + o[1]); inside(i, j) && self.hh(i, j) == lv - 1 }).collect();
        for (s, t, v) in groups(&nb) {
            if !v { continue }
            if self.m.l == 2 { self.belt(&w, s as f64 * p, t as f64 * p, if s == 0 { e0 } else { 0 }, if t == n { e1 } else { 0 }, z0, z0 + BELT); continue }
            let (u0, u1) = trimmed(di, s as f64 * p, t as f64 * p, if s == 0 { e0 } else { 0 }, if t == n { e1 } else { 0 }, 0.1, 0.3);
            self.band(&w, u0, u1, 0.1, z0, z0 + BELT, if s == 0 { e0 } else { 0 }, if t == n { e1 } else { 0 });
        }
        let nf = rnd_i((z1 - z0) / FL).max(1);
        if self.m.l == 2 { self.q(&w, "Wall", 0.0, n as f64 * p, 0.0, z0 + BELT, z1 - BELT) }
        for k in 0..n {
            let (c, u) = (l.run[k], k as f64 * p);
            let idx = if d[0] != 0 { c.0 } else { c.1 };
            let frame = |q: usize| q < n && self.kind(l, q, e0, e1) == 'F';
            match self.kind(l, k, e0, e1) {
                'F' => self.box_bay(&w, di, u, p, z0, z1, nf),
                'B' => { // its balconies run from frame to frame
                    let reach = [k > 0 && frame(k.wrapping_sub(1)), frame(k + 1)].map(|f| if f { -0.5 } else { 0.3 });
                    self.balcony_bay(&w, u, p, z0, z1, nf, nb[k], idx.div_euclid(2) % 2 == 0, reach)
                }
                _ => self.calm_bay(&w, u, p, z0, z1, nf, (lv == 1 && self.in_step(c.0 + o[0], c.1 + o[1])) as i32),
            }
        }
    }
    /// A pale band along a wall, 0.3 m deep behind its face. From afar only its front, its top and its open ends.
    #[allow(clippy::too_many_arguments)]
    fn band(&mut self, w: &Wall, u0: f64, u1: f64, o: f64, z0: f64, z1: f64, l0: i32, l1: i32) {
        if self.m.near() { self.b(w, "Trim", u0, u1, -0.3, o, z0, z1); return }
        self.skin(w, "Trim", u0, u1, -0.3, o, z0, z1, if z1 - z0 < 0.5 && self.m.l == 2 { "f" } else { "ft" });
        if l0 > 0 { self.skin(w, "Trim", u0, u1, -0.3, o, z0, z1, "l") }
        if l1 > 0 { self.skin(w, "Trim", u0, u1, -0.3, o, z0, z1, "r") }
    }
    /// One face that leans back to the wall, from its lower front edge to its upper back edge.
    fn lean(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, lo: V2, hi: V2) { self.m.quad(mat, w.at(u0, lo[0], lo[1]), w.at(u1, lo[0], lo[1]), w.at(u1, hi[0], hi[1]), w.at(u0, hi[0], hi[1])) }
    /// The same band from far away: one face that leans back to the wall at its top, mitred at the corners.
    #[allow(clippy::too_many_arguments)]
    fn belt(&mut self, w: &Wall, u0: f64, u1: f64, l0: i32, l1: i32, z0: f64, z1: f64) {
        let e = |l: i32| 0.12 * l.signum() as f64;
        self.m.quad("Trim", w.at(u0 - e(l0), 0.12, z0), w.at(u1 + e(l1), 0.12, z0), w.at(u1, 0.0, z1), w.at(u0, 0.0, z1));
    }
    /// Which bay stands where. A column of bays keeps its kind from the ground to the roof, so timber climbs in line.
    fn kind(&self, l: &Line, k: usize, e0: i32, e1: i32) -> char {
        let ((i, j), o, di, lv, n) = (l.run[k], DIRS[l.di].1, l.di, l.lv, l.run.len());
        let (a, b, idx) = (i + o[0], j + o[1], if di % 2 == 0 { i } else { j });
        let far = (if di != 3 { k } else { n - 1 - k }) as i32;
        if self.calm.contains(&(di, lv, i, j)) || (k == 0 && e0 < 0) || (k == n - 1 && e1 < 0) || (lv == 1 && (self.in_step(a, b) || self.in_step(a, b + 1))) { return 'C' }
        if di == 0 {
            if self.nx >= 9 && i % 5 == 4 && !(k == n - 1 && e1 > 0) { return 'C' }
            return if i % 2 == 0 { 'F' } else { 'B' };
        }
        if self.sh == 3 && lv == self.k + 1 { return if far == 1 { 'B' } else { 'C' } } // flat walls under the outer eaves
        if di != 2 { return [['F', 'B', 'C'], ['B', 'C', 'F']][(di == 3) as usize][(j % 3) as usize] }
        let tot = self.nx;
        let t = ['C', 'B', 'F'][((idx + (tot % 3 == 2) as i32) % 3) as usize];
        if t == 'B' && ((k == 0 && e0 > 0) || (k == n - 1 && e1 > 0)) { 'C' } else { t }
    }
    /// A thin dark rail behind the kerb of every terrace.
    #[allow(clippy::too_many_arguments)]
    fn rail(&mut self, w: &Wall, di: usize, u0: f64, u1: f64, l0: i32, l1: i32, z: f64) {
        let f = |e: i32| 0.4 * e.signum() as f64;
        let (a, b, e) = (u0 + f(l0), u1 - f(l1), 0.004 * (di % 2) as f64);
        if self.m.l > 0 { self.skin(w, "Dark", a, b, -0.44, -0.36, z + 0.96, z + 1.07 - e, "ft"); self.q(w, "Dark", b, a, -0.44, z + 0.96, z + 1.07 - e); return }
        let k = rnd_i((b - a) / 2.4).max(1);
        self.bx(w, "Dark", a, b, -0.43, -0.37, z + 1.0 - e, z + 1.07 - e, "b"); self.bx(w, "Dark", a, b, -0.42, -0.38, z + 0.66 - e, z + 0.7 - e, "blr");
        for q in 0..=k { let u = a + 0.03 + (b - a - 0.06) * q as f64 / k as f64; self.bx(w, "Dark", u - 0.03, u + 0.03, -0.43, -0.37, z, z + 1.0, "bt") }
    }
    // ---------------------------------------------------------------- planting and garden furniture
    /// A shrub: three uneven rings of leaves. `r` along the direction `dir` and across it.
    #[allow(clippy::too_many_arguments)]
    fn bush(&mut self, c: V3, dir: V2, r: V2, hh: f64, mat: &str, rings: &[V2; 3], under: bool) {
        let (n, mut t) = (self.m.pick(5, 4, 4), Dice::at(c));
        let rings: &[V2] = if self.m.near() { rings } else { &[[1.0, 0.0], [0.74, 0.92]] };
        let ring: Vec<Vec<V3>> = rings.iter().enumerate().map(|(k, [f, q])| (0..n).map(|i| {
            let a = 2.0 * PI * i as f64 / n as f64 + k as f64 * 0.5;
            let (u, v) = (a.cos() * r[0] * f * t.u(0.85, 1.15), a.sin() * r[1] * f * t.u(0.85, 1.15));
            [c[0] + dir[0] * u - dir[1] * v, c[1] + dir[1] * u + dir[0] * v, c[2] + hh * q]
        }).collect()).collect();
        for p in ring.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, p[0][i], p[0][j], p[1][j], p[1][i]) } }
        self.m.poly(mat, &ring[ring.len() - 1]);
        if under { let r: Vec<V3> = ring[0].iter().rev().copied().collect(); self.m.poly(mat, &r) }
    }
    /// A low mass of leaves along a line: a strip with an uneven back, soft at both ends. `r` half its width.
    #[allow(clippy::too_many_arguments)]
    fn drift(&mut self, a: V3, b: V3, r: f64, hh: f64, mat: &str) {
        let mut t = Dice::at(a);
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        if l < 0.2 { return }
        let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        let step = self.m.pick(0.78, 1.7, 4.0);
        let n = ((l / step).round() as usize).max(self.m.pick(2, 1, 1));
        let ends = self.m.l == 0;
        let rows: Vec<[V3; 4]> = (0..=n).map(|k| {
            let end = ends && (k == 0 || k == n);
            let (g, h) = (r * if end { 0.6 } else { t.u(0.86, 1.12) }, hh * if end { 0.62 } else if ends { t.u(0.72, 1.24) } else { 0.96 });
            let lean = t.u(-0.18, 0.18) * r;
            let p = lerp(a, b, k as f64 / n as f64);
            let at = |s: f64, z: f64| [p[0] - d[1] * s, p[1] + d[0] * s, p[2] + z];
            [at(-g, 0.0), at(-g * 0.72 + lean, h), at(g * 0.72 + lean, h * 0.94), at(g, 0.0)]
        }).collect();
        for p in rows.windows(2) { for k in 0..3 { self.m.quad(mat, p[0][k], p[1][k], p[1][k + 1], p[0][k + 1]) } }
        let q = rows[0]; self.m.quad(mat, q[0], q[1], q[2], q[3]);
        let q = rows[n]; self.m.quad(mat, q[3], q[2], q[1], q[0]);
    }
    /// A planted border: drifts of different leaves, some shrubs that stand up out of it.
    fn border(&mut self, a: f64, b: f64, c: f64, d: f64, z: f64) {
        if c - a < 0.3 || d - b < 0.3 { return }
        let along = c - a > d - b;
        let (l, r) = ((c - a).max(d - b), (c - a).min(d - b) * 0.5);
        let at = |u: f64| if along { [a + u, (b + d) / 2.0, z] } else { [(a + c) / 2.0, b + u, z] };
        let far = self.m.l == 2;
        if far { self.m.bx("GreenF", a, b, z - 0.1, c, d, z + 0.46, if along { "btlr" } else { "btfk" }) }
        let mut t = Dice::at([a + 0.37, b, z]);
        let (mut u, mut last) = (0.0, 9);
        while u < l - 0.35 {
            let mut e = u + t.u(1.7, 3.6);
            if l - e < 0.9 { e = l }
            let mut k = t.n(8);
            if k == last { k = (k + 3) % 8 }
            last = k;
            let (mat, hh) = match k { 0 | 1 | 2 => ("Green", t.u(0.45, 0.75)), 3 | 4 => ("Green2", t.u(0.35, 0.6)), 5 => ("Bloom", t.u(0.26, 0.38)), _ => ("Green", 0.3) };
            if far { // the same drifts, only their colours, on one low hedge
                let [p, q] = [at(u), at(e)];
                let [x0, y0, x1, y1] = if along { [p[0], b, q[0], d] } else { [a, p[1], c, q[1]] };
                self.flat(mat, x0, y0, x1, y1, z + 0.46);
                if k > 5 { for _ in 0..(((e - u) / 1.25) as i32).max(1) { t.u(0.4, 0.62); t.u(0.7, 1.25); t.n(2); } }
                u = e; continue;
            }
            self.drift(at(u + 0.05), at(e - 0.05), r * 0.95, hh, mat);
            if k > 5 { // shrubs over a low carpet
                let m = ((e - u) / 1.25) as i32;
                for q in 0..m.max(1) {
                    let p = at(u + (e - u) * (q as f64 + 0.5) / m.max(1) as f64);
                    let (g, h, mat) = (t.u(0.4, 0.62).min(r.max(0.35) * 1.2), t.u(0.7, 1.25), t.of(&["Green2", "Green"]));
                    self.bush(p, [1.0, 0.0], [g, g], h, mat, &BUSH, false);
                }
            }
            u = e;
        }
    }
    /// Leaves that pour over the edge in a few long swags with a ragged hem, no two alike.
    fn spill(&mut self, w: &Wall, u0: f64, u1: f64, z: f64) {
        let n = rnd_i((u1 - u0) / 9.5).max(1);
        let l = (u1 - u0) / n as f64;
        let mut t = Dice::at(w.at(u0, 0.0, z));
        for k in 0..n {
            let (half, u) = (t.u(0.8, 1.5), u0 + l * (k as f64 + t.u(0.25, 0.75)));
            let mat = t.of(&["Green", "Green", "Green2"]);
            let (drop, peak) = (t.u(0.55, 0.85), t.u(0.6, 1.7));
            let (a, b) = ((u - half).max(u0), (u + half).min(u1));
            if b - a < 1.2 { continue }
            if self.m.l == 2 { self.lean(w, "GreenF", a + 0.2, b - 0.2, [0.44, z - drop * 0.75], [0.12, z + 0.02]); continue }
            let m = self.m.pick(((b - a) / 0.3).round() as usize, 3, 1);
            let row: Vec<[V3; 5]> = (0..=m).map(|q| {
                let e = q as f64 / m as f64;
                let s = (PI * e.powf(peak)).sin().max(0.0).powf(0.7) * 0.88 + 0.12; // thin at both ends, longest somewhere between
                let (low, out) = (drop * s * if q % 2 == 0 { t.u(0.8, 1.12) } else { t.u(0.62, 0.9) }, 0.25 + 0.16 * s * t.u(0.6, 1.3));
                let u = a + (b - a) * e;
                [w.at(u, 0.205, z - low), w.at(u, out, z - low * 0.7), w.at(u, out + 0.02, z - 0.02), w.at(u, 0.14, z + 0.09 * s), w.at(u, 0.02, z + 0.005)]
            }).collect();
            for p in row.windows(2) { for q in 0..4 { self.m.quad(mat, p[0][q], p[1][q], p[1][q + 1], p[0][q + 1]) } }
            let (p, q) = (row[0], row[m]);
            self.m.poly(mat, &[p[4], p[3], p[2], p[1], p[0]].iter().rev().copied().collect::<Vec<_>>()); self.m.poly(mat, &[q[4], q[3], q[2], q[1], q[0]]);
        }
    }
    /// A small tree: a trunk and two uneven crowns.
    fn tree(&mut self, x: f64, y: f64, z: f64, s: f64, mat: Option<&'static str>) {
        let mut t = Dice::at([x, y, z]);
        let mat = mat.unwrap_or(t.of(&["Green", "Green", "Green2"]));
        if self.m.near() { self.m.bx("Wood", x - 0.09, y - 0.09, z, x + 0.09, y + 0.09, z + 1.5 * s, "b") }
        let (n, a) = (self.m.pick(7, 5, 4), t.u(0.0, 2.0 * PI));
        let rings: &[V2] = if self.m.l == 2 { &[[1.0, 0.16], [0.72, 0.9]] } else { &[[0.36, 0.0], [0.95, 0.24], [0.94, 0.6], [0.45, 0.95]] };
        for (dx, dy, r, up) in [(0.0, 0.0, 1.32, 1.2), (a.cos() * 0.82, a.sin() * 0.82, 0.86, 1.05)] {
            if self.m.l > 0 && dx != 0.0 { return }
            let g = r * s * if self.m.l > 0 { 1.12 } else { 1.0 };
            let ring: Vec<Vec<V3>> = rings.iter().enumerate().map(|(k, [f, q])| (0..n).map(|i| {
                let b = 2.0 * PI * i as f64 / n as f64 + k as f64 * 0.5 + a;
                [x + dx * s + b.cos() * g * f * t.u(0.88, 1.12), y + dy * s + b.sin() * g * f * t.u(0.88, 1.12), z + s * (up + 1.62 * r * q)]
            }).collect()).collect();
            for p in ring.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, p[0][i], p[0][j], p[1][j], p[1][i]) } }
            self.m.poly(mat, &ring[ring.len() - 1]);
        }
    }
    fn flat(&mut self, mat: &str, a: f64, b: f64, c: f64, d: f64, z: f64) { self.m.quad_uv(mat, [a, b, z], [c, b, z], [c, d, z], [a, d, z], [[a, b], [c, b], [c, d], [a, d]], [0.0; 2]) }
    fn pergola(&mut self, a: f64, b: f64, c: f64, d: f64, z: f64) {
        if c - a < 1.2 || d - b < 0.8 { return }
        let hh = 2.6;
        if self.m.l == 2 { // broad slats, as much timber as the thin ones
            for q in 0..3 { let x = a + (c - a) * (q as f64 + 0.5) / 3.0; let g = (c - a) * 0.075; self.flat("Wood", x - g, b - 0.25, x + g, d + 0.25, z + hh + 0.2) }
            return;
        }
        let n = (((c - a) / 0.62) as i32).max(4);
        for i in 0..=n {
            let x = a + (c - a) * i as f64 / n as f64;
            if self.m.near() { self.m.bx("Wood", x - 0.06, b - 0.25, z + hh, x + 0.06, d + 0.25, z + hh + 0.21, ""); continue }
            self.flat("Wood", x - 0.06, b - 0.25, x + 0.06, d + 0.25, z + hh + 0.21);
            for (g, t) in [(0.06, true), (-0.06, false)] { self.side("Wood", &[[x + g, b - 0.25, z + hh], [x + g, d + 0.25, z + hh], [x + g, d + 0.25, z + hh + 0.21], [x + g, b - 0.25, z + hh + 0.21]], t) }
        }
        for y in [b, d] {
            self.m.bx("Wood", a - 0.25, y - 0.09, z + hh - 0.24, c + 0.25, y + 0.09, z + hh, "");
            for x in [a, c] { self.m.bx("Wood", x - 0.1, y - 0.1, z, x + 0.1, y + 0.1, z + hh - 0.24, "b") }
        }
    }
    /// A face written as seen from one side, turned round when it looks the other way.
    fn side(&mut self, mat: &str, p: &[V3], fwd: bool) { if fwd { self.m.poly(mat, p) } else { let r: Vec<V3> = p.iter().rev().copied().collect(); self.m.poly(mat, &r) } }
    /// A greenhouse that leans against the tier wall: metal frame, glass sides, a seamed roof.
    fn greenhouse(&mut self, a: f64, c: f64, d: f64, z: f64) {
        let (dp, h0, h1, near) = (2.5, 2.15, 2.95, self.m.near());
        let b = d - dp;
        let top = |y: f64| z + h0 + (y - b) / dp * (h1 - h0);
        if self.m.l < 2 { self.m.bx("Trim", a, b, z, c, d, z + 0.45, "bkt") }
        let lo = if self.m.l < 2 { 0.45 } else { 0.0 };
        let n = rnd_i((c - a) / 1.2).max(2);
        self.m.quad_uv("Glass", [a, b + 0.04, z + lo], [c, b + 0.04, z + lo], [c, b + 0.04, z + h0], [a, b + 0.04, z + h0], [[0.0, 0.8], [c - a, 0.8], [c - a, 2.4], [0.0, 2.4]], [0.0; 2]);
        for (x, s) in [(a + 0.04, -1), (c - 0.04, 1)] {
            let mut t = vec![[x, b + 0.04, z + lo], [x, d, z + lo], [x, d, z + h1], [x, b + 0.04, z + h0]];
            if s < 0 { t.reverse() }
            self.m.poly_uv("Glass", &t, &[[0.0, 0.8], [dp, 0.8], [dp, 3.2], [0.0, 2.4]], [0.0; 2]);
        }
        if near {
            for q in 0..=n { let x = a + 0.04 + (c - a - 0.08) * q as f64 / n as f64; self.m.bx("Dark", x - 0.05, b - 0.03, z + 0.45, x + 0.05, b + 0.08, z + h0, "bt") }
            for (x0, x1) in [(a - 0.02, a + 0.08), (c - 0.08, c + 0.02)] { for y in [b + dp * 0.36, b + dp * 0.7] { self.m.bx("Dark", x0, y - 0.04, z + 0.45, x1, y + 0.04, top(y), "bt") } }
        }
        let (a, bb, y0, t) = (a - 0.15, c + 0.15, b - 0.25, 0.14);
        self.m.quad("Roof", [a, y0, top(y0) + t], [bb, y0, top(y0) + t], [bb, d, top(d) + t], [a, d, top(d) + t]);
        self.m.quad("Dark", [a, y0, top(y0)], [bb, y0, top(y0)], [bb, y0, top(y0) + t], [a, y0, top(y0) + t]);
        if !near { return }
        self.m.quad("Dark", [bb, y0, top(y0)], [a, y0, top(y0)], [a, d, top(d)], [bb, d, top(d)]);
        for (x, s) in [(a, -1), (bb, 1)] { self.side("Dark", &[[x, y0, top(y0)], [x, d, top(d)], [x, d, top(d) + t], [x, y0, top(y0) + t]], s > 0) }
        for q in 1..n {
            let (x, u) = (a + (bb - a) * q as f64 / n as f64, t + 0.03);
            self.m.quad("Dark", [x - 0.04, y0, top(y0) + u], [x + 0.04, y0, top(y0) + u], [x + 0.04, d, top(d) + u], [x - 0.04, d, top(d) + u]);
        }
    }
    /// Planting beds inside every parapet.
    fn beds(&mut self, l: &Line) {
        if l.lv == self.k + 1 { return }
        let (d, o) = DIRS[l.di];
        let roof: Vec<bool> = l.run.iter().map(|c| self.hh(c.0, c.1) == l.lv).collect();
        let (e0, e1) = self.ends(l);
        for (s, t, v) in groups(&roof) {
            if !v { continue }
            let (c0, c1) = (l.run[s], l.run[t - 1]);
            let (l0, l1) = (if s == 0 { e0 } else { 2 }, if t == l.run.len() { e1 } else { 2 });
            let (xa, xb) = (self.xx(c0.0.min(c1.0)), self.xx(c0.0.max(c1.0) + 1));
            let (ya, yb) = (self.yy(c0.1.min(c1.1)), self.yy(c0.1.max(c1.1) + 1));
            let z = self.z[l.lv as usize];
            let [a, b, c, dd] = if d[0] != 0 {
                let f = |e: i32| if e == 1 { 0.5 } else { 0.02 };
                let (lo, hi) = if d[0] > 0 { (l0, l1) } else { (l1, l0) };
                if o[1] < 0 { [xa + f(lo), ya + 0.5, xb - f(hi), ya + BED] } else { [xa + f(lo), yb - BED, xb - f(hi), yb - 0.5] }
            } else {
                let (lo, hi) = if d[1] > 0 { (l0, l1) } else { (l1, l0) };
                let f = |e: i32| match e { 1 => BED + 0.02, -1 => -BED, _ => 0.02 };
                if o[0] > 0 { [xb - BED, ya + f(lo), xb - 0.5, yb - f(hi)] } else { [xa + 0.5, ya + f(lo), xa + BED, yb - f(hi)] }
            };
            if c - a < 0.5 || dd - b < 0.5 { continue }
            let kh = if l.lv == 0 { 0.5 } else { 0.3 };
            if self.m.l < 2 { self.m.bx("Trim", a, b, z, c, dd, z + kh, "bt"); self.flat("Lawn", a, b, c, dd, z + kh) }
            self.border(a + 0.08, b + 0.08, c - 0.08, dd - 0.08, z + kh - 0.04);
        }
    }
    fn garden(&mut self, r: Rect4, lv: i32, theme: Theme) {
        let (i0, i1, j0, j1) = r;
        let z = self.z[lv as usize];
        let gb = self.greenh.iter().find(|g| (g.0, g.1, g.2) == (lv, i0, j0)).map(|g| g.3);
        let hg = |i: i32, j: i32| if self.in_step(i, j) { lv + 1 } else { self.hh(i, j) };
        let side = [(i0..i1).map(|i| hg(i, j0 - 1)).max(), (j0..j1).map(|j| hg(i1, j)).max(), (i0..i1).map(|i| hg(i, j1)).max(), (j0..j1).map(|j| hg(i0 - 1, j)).max()];
        let mut q = side.map(|t| { let t = t.unwrap_or(-1); if t < lv { BED + 0.05 } else if t > lv { 1.35 } else { 0.1 } });
        let (xa, xb, ya, yb) = (self.xx(i0), self.xx(i1), self.yy(j0), self.yy(j1));
        self.flat("Paving", xa, ya, xb, yb, z + 0.03);
        if let Some(gb) = gb {
            let (g0, g1) = (self.xx(gb), self.xx(gb + 1));
            self.greenhouse(g0 + 0.1, g1 - 0.1, yb, z + 0.03);
            q[2] = 2.9;
            self.pergola(xa + q[3] + 0.5, yb - 2.55, (g0 - 0.6).min(xa + q[3] + 6.2), yb - 1.0, z);
        }
        let (a, b, c, d) = (xa + q[3], ya + q[0], xb - q[1], yb - q[2]);
        if c - a < 0.7 || d - b < 0.7 { return }
        let (wide, long, along) = ((c - a).min(d - b), (c - a).max(d - b), c - a > d - b);
        if wide < 3.4 { // a terrace one bay deep: a strip of lawn or beds with a path along the homes
            if theme == Theme::Lawn {
                self.flat("Lawn", a, b, c, d, z + 0.16);
                let n = rnd_i(long / if along { self.px } else { self.py } / 2.0).max(1);
                for k in 0..n {
                    let t = (k as f64 + 0.5) / n as f64;
                    self.tree(a + (c - a) * if along { t } else { 0.5 }, b + (d - b) * if along { 0.5 } else { t }, z + 0.05, 1.0, None);
                }
            } else {
                let n = rnd_i(long / 2.6).max(1);
                for k in 0..n {
                    let (t0, t1) = (k as f64 / n as f64, (k + 1) as f64 / n as f64);
                    let e = if along { [a + (c - a) * t0 + 0.2, b, a + (c - a) * t1 - 0.2, d] } else { [a, b + (d - b) * t0 + 0.2, c, b + (d - b) * t1 - 0.2] };
                    if self.m.l < 2 { self.m.bx("Wood", e[0], e[1], z, e[2], e[3], z + 0.4, "bt"); self.flat("Lawn", e[0], e[1], e[2], e[3], z + 0.4) }
                    self.border(e[0] + 0.08, e[1] + 0.08, e[2] - 0.08, e[3] - 0.08, z + 0.36);
                }
            }
            return;
        }
        let n = rnd_i(long / 15.5).max(1);
        if n > 1 && theme != Theme::Court {
            let ths = if lv % 2 != 0 { [Theme::Lawn, Theme::Veg, Theme::Orchard] } else { [Theme::Veg, Theme::Lawn, Theme::Orchard] };
            for k in 0..n {
                let (t0, t1) = (k as f64 / n as f64, (k + 1) as f64 / n as f64);
                let (g0, g1) = (if k > 0 { 0.5 } else { 0.0 }, if k < n - 1 { 0.5 } else { 0.0 });
                let t = if theme == Theme::Orchard && k % 2 == 0 { theme } else { ths[k as usize % 3] };
                if along { self.room(a + (c - a) * t0 + g0, b, a + (c - a) * t1 - g1, d, z, t) } else { self.room(a, b + (d - b) * t0 + g0, c, b + (d - b) * t1 - g1, z, t) }
            }
            return;
        }
        self.room(a, b, c, d, z, theme);
    }
    fn room(&mut self, a: f64, b: f64, c: f64, d: f64, z: f64, theme: Theme) {
        let cx = (a + c) / 2.0;
        match theme {
            Theme::Court => {
                let m = ((c - a) * 0.4).min(2.0);
                for (x0, x1) in [(a, cx - m / 2.0), (cx + m / 2.0, c)] {
                    let mut d = d;
                    if x1 - x0 > 9.0 && d - b > 9.0 {
                        let (m, west) = (b + (d - b) * 0.5, x0 == a);
                        self.room(x0, m + 0.7, x1, d, z, if west { Theme::Orchard } else { Theme::Veg });
                        d = m - 0.7;
                    }
                    self.flat("Lawn", x0, b, x1, d, z + 0.16);
                    let (u, v) = (rnd_i((x1 - x0) / 7.2).max(1), rnd_i((d - b) / if x1 - x0 < 8.0 { 3.4 } else { 5.2 }).max(1));
                    for p in 0..u { for q in 0..v { // loose groups, not an orchard
                        let mut t = Dice::at([x0 + p as f64, b + q as f64, z]);
                        let (lu, lv) = ((x1 - x0) / u as f64, (d - b) / v as f64);
                        let (jx, jy, s) = if lu < 3.0 { (0.5, 0.5, 0.72) } else { (t.u(0.3, 0.7), t.u(0.35, 0.65), t.u(0.8, 1.15)) };
                        self.tree(x0 + lu * (p as f64 + jx), b + lv * (q as f64 + jy), z + 0.05, s, None);
                    } }
                }
                self.flat("Base", cx - m / 2.0 + 0.15, b, cx + m / 2.0 - 0.15, d + if self.step.is_some() { 0.6 } else { 0.0 }, z + 0.17);
            }
            Theme::Orchard => {
                self.flat("Lawn", a, b, c, d, z + 0.16);
                let (u, v) = (rnd_i((c - a) / 3.6).max(2), rnd_i((d - b) / 3.6).max(1));
                for p in 0..u { for q in 0..v { self.tree(a + (c - a) * (p as f64 + 0.5) / u as f64, b + (d - b) * (q as f64 + 0.5) / v as f64, z + 0.05, 0.78, Some("Green2")) } }
            }
            Theme::Veg => {
                let (mut y, mut k) = (b + 0.1, 0);
                let cols = rnd_i((c - a) / 8.5).max(1);
                let l = (c - a + 0.9) / cols as f64 - 0.9;
                let pg = d - b > 6.5;
                while y + 1.1 <= d - if pg { 3.0 } else { 0.0 } {
                    for col in 0..cols {
                        let a = a + col as f64 * (l + 0.9);
                        if self.m.l == 2 { self.m.bx(["Green2", "GreenF", "Green2", "Bloom", "GreenF"][((k * 2 + col * 3) % 5) as usize], a, y + 0.1, z, a + l, y + 0.95, z + 0.7, "bk"); continue }
                        self.m.bx("Wood", a, y, z, a + l, y + 1.1, z + 0.42, "bt"); self.flat("Soil", a, y, a + l, y + 1.1, z + 0.42);
                        // every bed grows something else: salad, beans, flowers for the bees
                        let mut t = Dice::at([a, y, z]);
                        let (mat, r, hh) = [("Green2", 0.36, 0.26), ("Green", 0.34, 0.62), ("Green2", 0.4, 0.46), ("Bloom", 0.3, 0.34), ("Green", 0.42, 0.36)][((k * 2 + col * 3) % 5) as usize];
                        let cut = l * t.u(0.35, 0.7);
                        self.drift([a + 0.12, y + 0.55, z + 0.4], [a + cut, y + 0.55, z + 0.4], r, hh, mat);
                        self.drift([a + cut + 0.25, y + 0.55, z + 0.4], [a + l - 0.12, y + 0.55, z + 0.4], r, hh * t.u(0.7, 1.0), if mat == "Bloom" { "Green" } else { mat });
                    }
                    y += 2.0; k += 1;
                }
                if pg { self.pergola(a + 0.4, d - 2.7, (c - 0.3).min(a + 5.2), d - 0.4, z) }
            }
            Theme::Lawn => {
                if d - b > 1.3 * (c - a) { // a long narrow one: the grass runs its length, the pergola stands across the far end
                    let y = d - (0.36 * (d - b)).min(5.0);
                    self.flat("Lawn", a, b, c, y, z + 0.16);
                    self.pergola(a + 0.35, y + 0.75, c - 0.35, d - 0.45, z);
                    for (t, v, s) in [(0.55, 0.8, 1.2), (0.35, 0.5, 0.85), (0.62, 0.17, 0.95)] { self.tree(a + (c - a) * t, b + (y - b) * v, z + 0.05, s, None) }
                    return;
                }
                // grass up to a path along the homes, a paved place under a pergola at one end, trees in a group at the other
                self.flat("Lawn", a, b, c, d - 0.5, z + 0.16);
                let (pc, pb) = ((a + (c - a) * 0.45).min(a + 6.2), b + (d - b) * 0.42);
                self.flat("Paving", a, pb, pc, d - 0.5, z + 0.22);
                self.pergola(a + 0.45, pb + 0.45, pc - 0.45, d - 0.6, z);
                if d - b > 6.0 && c - pc > 3.5 { self.border(pc + 0.9, d - 1.5, c - 0.6, d - 0.6, z + 0.12) }
                for (t, v, s) in [(0.86, 0.56, 1.25), (0.68, 0.3, 0.9), (0.14, 0.14, 0.8)] { self.tree(a + (c - a) * t, b + (d - b) * v, z + 0.05, s, None) }
            }
        }
    }
    /// The inner end of the court is one storey up: a common room with a garden on it, and a broad flight of steps that
    /// carries the path on.
    fn court_step(&mut self, s: Rect4) {
        let (a, b, c, d) = (self.xx(s.0), self.yy(s.2), self.xx(s.1), self.yy(s.3));
        let (z, zt, cx, sw, l) = (GH, GH + FL, (a + c) / 2.0, 1.0, c - a);
        let w = Wall::new([a, b], [1.0, 0.0]);
        let stair = b - self.yy(1) > 5.2;
        let (m0, m1) = if stair { (l / 2.0 - sw - 0.15, l / 2.0 + sw + 0.15) } else { (l / 2.0, l / 2.0) };
        for (u0, u1) in [(0.0, m0), (m1, l)] {
            if u1 - u0 < 0.8 { continue }
            self.q(&w, "Wall", u0, u1, 0.0, z, z + 0.3); self.q(&w, "Wall", u0, u1, 0.0, zt - 0.5, zt - BELT);
            self.jamb(&w, "Wood", u0 + 0.3, u1 - 0.3, 0.0, 0.35, z + 0.3, zt - 0.5, "Wood"); self.gl(&w, "Glass", u0 + 0.3, u1 - 0.3, -0.35, z + 0.3, zt - 0.5, zt);
            for x in [u0, u1 - 0.3] { self.q(&w, "Wall", x, x + 0.3, 0.0, z + 0.3, zt - 0.5) }
            let k = rnd_i((u1 - u0) / 1.5).max(2);
            for q in 1..k { let x = u0 + 0.3 + (u1 - u0 - 0.6) * q as f64 / k as f64; self.bx(&w, "Wood", x - 0.06, x + 0.06, -0.35, -0.08, z + 0.3, zt - 0.5, "kbt") }
            self.bx(&w, "Trim", u0, u1, -0.3, 0.12, zt - BELT, zt + 0.2, "t"); self.bx(&w, "Trim", u0, u1, -0.36, 0.2, zt + 0.2, zt + 0.32, "");
            self.bx(&w, "Dark", u0, u1, -0.43, -0.37, zt + 1.0, zt + 1.07, ""); self.bx(&w, "Dark", u0, u1, -0.42, -0.38, zt + 0.66, zt + 0.7, "klr");
            for q in 0..=k { let x = u0 + 0.03 + (u1 - u0 - 0.06) * q as f64 / k as f64; self.bx(&w, "Dark", x - 0.03, x + 0.03, -0.43, -0.37, zt, zt + 1.0, "bt") }
            self.spill(&w, u0 + 0.2, u1 - 0.2, zt + 0.3);
        }
        if stair {
            let (ns, run) = (12, 4.3);
            if self.m.l == 2 { self.m.quad("Base", [cx - sw, b - run, z + 0.1], [cx + sw, b - run, z + 0.1], [cx + sw, b, zt + 0.05], [cx - sw, b, zt + 0.05]) } else { for q in 0..ns {
                let y0 = b - run + run * q as f64 / ns as f64;
                self.m.bx("Base", cx - sw, y0, z + FL * q as f64 / ns as f64, cx + sw, (y0 + run / ns as f64 + 0.02).min(b), z + FL * (q + 1) as f64 / ns as f64, "bklr");
            } }
            for s in [-1.0, 1.0] {
                let x = cx + s * (sw + 0.075);
                let p = [[b - run - 0.1, z], [b, z], [b, zt + 0.42], [b - run - 0.1, z + 0.42]];
                for (x, e) in [(x - 0.075, -1), (x + 0.075, 1)] { let t = p.map(|q| [x, q[0], q[1]]); self.side("Trim", &t, e > 0) }
                self.m.quad("Trim", [x - 0.075, p[3][0], p[3][1]], [x + 0.075, p[3][0], p[3][1]], [x + 0.075, b, zt + 0.42], [x - 0.075, b, zt + 0.42]);
                self.m.quad("Trim", [x - 0.075, p[0][0], z], [x + 0.075, p[0][0], z], [x + 0.075, p[3][0], p[3][1]], [x - 0.075, p[3][0], p[3][1]]);
            }
        }
        self.flat("Paving", a, b, c, d, zt + 0.02);
        let m = 0.95;
        self.flat("Base", cx - m, b, cx + m, d - 1.0, zt + 0.08);
        for (x0, x1) in [(a + 1.0, cx - m - 0.15), (cx + m + 0.15, c - 1.0)] {
            if x1 - x0 < 0.7 || d - 1.2 - (b + 0.6) < 0.7 { continue }
            self.m.bx("Trim", x0, b + 0.6, zt, x1, d - 1.2, zt + 0.36, "bt"); self.flat("Lawn", x0, b + 0.6, x1, d - 1.2, zt + 0.36);
            let (u, k) = (rnd_i((x1 - x0) / 5.0).max(1), rnd_i((d - b - 1.8) / 3.2).max(1));
            for p in 0..u { for q in 0..k { self.tree(x0 + (x1 - x0) * (p as f64 + 0.5) / u as f64, b + 0.6 + (d - b - 1.8) * (q as f64 + 0.5) / k as f64, zt + 0.3, 0.66, None) } }
            self.border(x0 + 0.1, b + 0.7, x1 - 0.1, b + 1.5, zt + 0.32);
        }
    }
    // ---------------------------------------------------------------- the roof houses
    /// A gable with sun panels on its south slope: the ridge along the back street, or (turn) looking down the stair to the front street.
    fn gable(&mut self, r: Rect4, turn: bool) {
        let (mut a, mut b, mut c, mut d) = (self.xx(r.0), self.yy(r.2), self.xx(r.1), self.yy(r.3));
        if turn { (a, b, c, d) = (b, -c, d, -a) }
        let p3 = |p: V3| if turn { [-p[1], p[0], p[2]] } else { p };
        let z = self.z[self.k as usize + 1] + 0.1;
        let m = (b + d) / 2.0;
        let zr = z + (d - b) * if turn { 0.36 } else { 0.31 };
        let (s, t, v) = ((zr - z) / (m - b), 0.26, if turn { 0.0 } else { 0.35 });
        let (aa, bb) = (a - 0.35, c + 0.35);
        let lod = self.m.l;
        let me = &mut *self.m;
        let mut face = |mat: &str, p: &[V3], fwd: bool, uv: Option<&[V2]>| {
            let mut q: Vec<V3> = p.iter().map(|p| p3(*p)).collect();
            if !fwd { q.reverse() }
            match uv { Some(u) => me.poly_uv(mat, &q, u, [0.0; 2]), None => me.poly(mat, &q) }
        };
        // the little window under the ridge, smaller in a small gable and left out of a tiny one
        let k = (((m - b) * s - 0.1) / (1.37 + 0.87 * s)).min(1.0);
        for (x, sg) in [(a, -1.0), (c, 1.0)] {
            let f = sg > 0.0;
            face("Timber", &[[x, b, z - 0.05], [x, d, z - 0.05], [x, m, zr - 0.02]], f, None);
            if k < 0.4 { continue }
            let x = x + sg * 0.05;
            face("Glass", &[[x, m - 0.75 * k, z + 0.25 * k], [x, m + 0.75 * k, z + 0.25 * k], [x, m + 0.75 * k, z + 1.25 * k], [x, m - 0.75 * k, z + 1.25 * k]], f, Some(&[[0.0, 1.0], [1.4, 1.0], [1.4, 2.0], [0.0, 2.0]]));
            if lod == 0 { for [y0, y1, z0, z1] in [[-0.87, -0.75, 0.13, 1.37], [0.75, 0.87, 0.13, 1.37], [-0.75, 0.75, 1.25, 1.37], [-0.75, 0.75, 0.13, 0.25]] {
                let (x, y0, y1, z0, z1) = (x + sg * 0.05, y0 * k, y1 * k, z0 * k, z1 * k);
                face("Trim", &[[x, m + y0, z + z0], [x, m + y1, z + z0], [x, m + y1, z + z1], [x, m + y0, z + z1]], f, None);
            } }
        }
        let ze = z - v * s;
        let (y0, y1) = (b - v, d + v);
        face("Roof", &[[aa, y0, ze + t], [bb, y0, ze + t], [bb, m, zr + t], [aa, m, zr + t]], true, None); face("Roof", &[[bb, y1, ze + t], [aa, y1, ze + t], [aa, m, zr + t], [bb, m, zr + t]], true, None);
        face("Trim", &[[aa, y0, ze], [bb, y0, ze], [bb, y0, ze + t], [aa, y0, ze + t]], true, None); face("Trim", &[[bb, y1, ze], [aa, y1, ze], [aa, y1, ze + t], [bb, y1, ze + t]], true, None);
        if lod == 0 { face("Trim", &[[bb, y0, ze], [aa, y0, ze], [aa, m, zr], [bb, m, zr]], true, None); face("Trim", &[[aa, y1, ze], [bb, y1, ze], [bb, m, zr], [aa, m, zr]], true, None) }
        for (x, sg) in [(aa, -1.0), (bb, 1.0)] { for y in [y0, y1] { face("Trim", &[[x, y, ze], [x, m, zr], [x, m, zr + t], [x, y, ze + t]], (sg > 0.0) == (y < m), None) } }
        let (n, l, up) = (if lod < 2 { rnd_i((c - a) / 1.3).max(2) } else { 1 }, (c - a) - 0.5, 0.18);
        for k in 0..n {
            let (x0, x1) = (a + 0.25 + l * k as f64 / n as f64 + 0.04, a + 0.25 + l * (k + 1) as f64 / n as f64 - 0.04);
            let (p0, p1) = (b + 0.6, m - 0.35);
            let f = |y: f64| ze + t + (y - b + v) * s + up;
            face("Solar", &[[x0, p0, f(p0)], [x1, p0, f(p0)], [x1, p1, f(p1)], [x0, p1, f(p1)]], true, Some(&[[0.0, 0.0], [1.2, 0.0], [1.2, 3.0], [0.0, 3.0]]));
            if lod < 2 { face("Trim", &[[x0, p0, f(p0) - up], [x1, p0, f(p0) - up], [x1, p0, f(p0)], [x0, p0, f(p0)]], true, None) }
        }
        if lod > 0 { return }
        let k = ((c - a) / 0.9) as i32;
        for q in 0..=k { // standing seams on the other slope
            let x = a + (c - a) * q as f64 / k as f64;
            let f = |y: f64| zr + t - (y - m) * s;
            let (w, h, y0) = (0.04, 0.09, m);
            face("Dark", &[[x + w, y1, f(y1) + h], [x - w, y1, f(y1) + h], [x - w, y0, f(y0) + h], [x + w, y0, f(y0) + h]], true, None);
            face("Roof", &[[x + w, y0, f(y0)], [x + w, y1, f(y1)], [x + w, y1, f(y1) + h], [x + w, y0, f(y0) + h]], true, None);
            face("Roof", &[[x - w, y1, f(y1)], [x - w, y0, f(y0)], [x - w, y0, f(y0) + h], [x - w, y1, f(y1) + h]], true, None);
        }
    }
    /// A long roof tilted to the south sun; it carries the climb on up to the back corner.
    fn shed(&mut self, r: Rect4) {
        let (a, b, c, d) = (self.xx(r.0), self.yy(r.2), self.xx(r.1), self.yy(r.3));
        let zw = self.z[self.k as usize + 1] + 0.1;
        let (t, v, band) = (0.24, 0.34, 1.0);
        let (first, last) = (r.2 == self.sheds[0].2, r.3 == self.ny);
        let rise = |l: f64| (l * 0.17).min(1.7);
        let z = if first { zw } else { zw + rise(b - self.yy(self.sheds[0].2)) + band };
        let s = rise(d - b) / (d - b);
        let f = |y: f64| z + (y - b) * s + 0.02;
        let (aa, bb, b_, d_) = (a - v, c + v, b - v, d + if last { v } else { 0.0 });
        for (wl, flip) in [(Wall::new([c, b], [0.0, 1.0]), false), (Wall::new([a, d], [0.0, -1.0]), true)] {
            let l = d - b;
            let g = |u: f64| if flip { f(d - u) } else { f(b + u) };
            self.m.poly("Timber", &[wl.at(0.0, 0.0, zw - 0.05), wl.at(l, 0.0, zw - 0.05), wl.at(l, 0.0, g(l)), wl.at(0.0, 0.0, g(0.0))]);
            let k = rnd_i(l / 1.3).max(2);
            if self.m.near() { for q in 0..=k { let u = 0.05 + (l - 0.1) * q as f64 / k as f64; self.bx(&wl, "Timber", u - 0.05, u + 0.05, 0.0, 0.06, zw, g(u) - 0.03, "kbt") } }
        }
        let (l, n) = (c - a, r.1 - r.0);
        // windows under the high edge at the back, and between the two slopes
        let mut lights = vec![];
        if last { lights.push((Wall::new([c, d], [-1.0, 0.0]), zw, f(d))) }
        if !first { lights.push((Wall::new([a, b], [1.0, 0.0]), z - band + t, z)) }
        for (w, z, top) in lights {
            self.q(&w, "Timber", 0.0, l, 0.0, z - 0.05, top);
            for k in 0..n {
                let u = l * (k as f64 + 0.5) / n as f64;
                let (r, s0, s1) = ((l / n as f64 * 0.42).min(1.7), if top - z > 1.5 { (top - 1.3).max(z + 0.45) } else { z + 0.12 }, top - 0.14);
                if k > 0 { let e = l * k as f64 / n as f64; self.bx(&w, "Trim", e - 0.06, e + 0.06, 0.0, 0.07, z, top - 0.03, "kbt") }
                if s1 - s0 < 0.4 { continue }
                self.gl(&w, "Glass", u - r, u + r, 0.03, s0, s1, s1);
                for p in [u - r, u - r * 0.3, u + r] { self.bx(&w, "Dark", p - 0.05, p + 0.05, 0.0, 0.09, s0, s1, "kbt") }
                for p in [s0, s1] { self.b(&w, "Dark", u - r - 0.05, u + r + 0.05, 0.0, 0.09, p - 0.05, p + 0.05) }
            }
        }
        let q = [[aa, b_], [bb, b_], [bb, d_], [aa, d_]];
        self.m.poly("Roof", &q.map(|p| [p[0], p[1], f(p[1]) + t]));
        if self.m.near() { self.side("Trim", &q.map(|p| [p[0], p[1], f(p[1])]), false) }
        for i in 0..4 { let (p, r) = (q[i], q[(i + 1) % 4]); self.m.quad("Trim", at(p, f(p[1])), at(r, f(r[1])), at(r, f(r[1]) + t), at(p, f(p[1]) + t)) }
        let slope = |me: &mut Mesh, x0: f64, x1: f64, y0: f64, y1: f64, e: f64, mat: &str| me.quad_uv(mat, [x0, y0, f(y0) + t + e], [x1, y0, f(y0) + t + e], [x1, y1, f(y1) + t + e], [x0, y1, f(y1) + t + e], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], [0.0; 2]);
        let k = rnd_i((bb - aa) / 0.95);
        if self.m.near() { for q in 0..=k {
            let x = aa + 0.05 + (bb - aa - 0.1) * q as f64 / k as f64;
            slope(self.m, x - 0.04, x + 0.04, b_, d_, 0.08, "Roof");
            for (x, e) in [(x - 0.04, -1), (x + 0.04, 1)] { self.side("Roof", &[[x, b_, f(b_) + t], [x, d_, f(d_) + t], [x, d_, f(d_) + t + 0.08], [x, b_, f(b_) + t + 0.08]], e > 0) }
        } }
        let (ya, yb) = (b + 0.55, d - if last { 0.9 } else { 0.8 });
        let rows = (((yb - ya) / 2.6) as i32).max(1);
        let hp = (yb - ya) / rows as f64;
        for q in 0..rows { // one block of sun panels, with a margin of roof all round
            let y0 = ya + (yb - ya) * (q as f64 + 0.5) / rows as f64 - hp / 2.0;
            let (kx, l) = (if self.m.l < 2 { rnd_i((c - a - 1.6) / 1.25).max(2) } else { 1 }, c - a - 1.6);
            if self.m.l < 2 && q == 0 { // one tray in the colour of the roof under them all: its lines show between the panels, its edges close the block
                let (x0, x1, y1) = (a + 0.8, c - 0.8, yb);
                slope(self.m, x0, x1, y0 - 0.03, y1 + 0.03, 0.15, "Roof");
                let (y0, y1) = (y0 - 0.03, y1 + 0.03);
                self.m.quad("Roof", [x0, y0, f(y0) + t], [x1, y0, f(y0) + t], [x1, y0, f(y0) + t + 0.15], [x0, y0, f(y0) + t + 0.15]);
                self.m.quad("Roof", [x1, y1, f(y1) + t], [x0, y1, f(y1) + t], [x0, y1, f(y1) + t + 0.15], [x1, y1, f(y1) + t + 0.15]);
                for (x, e) in [(x0, -1), (x1, 1)] { self.side("Roof", &[[x, y0, f(y0) + t], [x, y1, f(y1) + t], [x, y1, f(y1) + t + 0.15], [x, y0, f(y0) + t + 0.15]], e > 0) }
            }
            for q in 0..kx {
                let (x0, x1) = (a + 0.8 + l * q as f64 / kx as f64 + 0.05, a + 0.8 + l * (q + 1) as f64 / kx as f64 - 0.05);
                slope(self.m, x0, x1, y0 + 0.05, y0 + hp - 0.05, 0.2, if self.m.l < 2 { "Solar" } else { "SolarF" });
            }
        }
    }
}

/// Pulls a band in or out at its two ends so that bands meet cleanly round a corner: south and north ones run through.
fn trimmed(di: usize, u0: f64, u1: f64, e0: i32, e1: i32, pr: f64, dep: f64) -> (f64, f64) {
    if di % 2 == 0 { return (u0 - if e0 > 0 { pr } else { 0.0 }, u1 + if e1 > 0 { pr } else { 0.0 }) }
    let f = |e: i32| if e > 0 { dep } else if e < 0 { pr } else { 0.0 };
    (u0 + f(e0), u1 - f(e1))
}
/// Neighbours that are the same, together: from, to, what.
fn groups<T: PartialEq + Copy>(seq: &[T]) -> Vec<(usize, usize, T)> {
    let mut out: Vec<(usize, usize, T)> = vec![];
    for (k, v) in seq.iter().enumerate() { match out.last_mut() { Some(l) if l.2 == *v => l.1 = k + 1, _ => out.push((k, k + 1, *v)) } }
    out
}

// ------------------------------------------------------------------ the ground floor
const ITEMS: [&str; 4] = ["Accent", "Green2", "Trim", "Balc"];
#[derive(Clone, Copy, PartialEq)]
enum Unit { Shop, Lobby, Home }

impl<'a> B<'a> {
    /// how far the glass sits behind the pier face
    fn rg(&self) -> f64 { match self.gr { 1 => 0.42, 2 => 0.8, _ => 0.3 } }
    /// the height of the openings
    fn zf(&self) -> f64 { if self.gr == 3 { 3.72 } else { 3.3 } }
    fn fascia(&mut self, w: &Wall, l: f64) { let z = self.zf(); self.q(w, "Base", 0.0, l, 0.0, z - 0.02, GH - BB) }
    fn pier(&mut self, w: &Wall, u: f64, wd: f64, dep: f64) {
        let z = self.zf();
        if self.m.l == 2 { self.q(w, "Base", u - wd / 2.0, u + wd / 2.0, 0.02, 0.08, z); return }
        self.bx(w, "Base", u - wd / 2.0, u + wd / 2.0, -dep, 0.0, 0.08, z, "bt"); if self.m.near() { self.bx(w, "Dark", u - wd / 2.0 - 0.04, u + wd / 2.0 + 0.04, -dep - 0.02, 0.04, 0.08, 0.4, "b") }
    }
    #[allow(clippy::too_many_arguments)]
    fn door(&mut self, w: &Wall, u: f64, o: f64, z: f64, wd: f64, hh: f64, mat: &str, leaves: i32) {
        let h = wd / 2.0;
        if !self.m.near() { // the leaf in its colour, the pane in it
            self.q(w, mat, u - h, u + h, o + 0.06, z, z + hh);
            self.gl(w, "Glass", u - h + 0.16, u + h - 0.16, o + 0.12, z + 0.35, z + hh - 0.14, 4.0);
            return;
        }
        self.bx(w, "Dark", u - h - 0.1, u - h, o - 0.05, o + 0.14, z, z + hh + 0.1, "kb"); self.bx(w, "Dark", u + h, u + h + 0.1, o - 0.05, o + 0.14, z, z + hh + 0.1, "kb"); self.bx(w, "Dark", u - h, u + h, o - 0.05, o + 0.14, z + hh, z + hh + 0.1, "klr");
        for k in 0..leaves {
            let a = u - h + wd * k as f64 / leaves as f64 + 0.02;
            let b = a + wd / leaves as f64 - 0.04;
            self.bx(w, mat, a, b, o - 0.05, o + 0.05, z, z + 0.35, "kb"); self.bx(w, mat, a, b, o - 0.05, o + 0.05, z + hh - 0.14, z + hh, "kt");
            for q in [a, b - 0.12] { self.bx(w, mat, q, q + 0.12, o - 0.05, o + 0.05, z + 0.35, z + hh - 0.14, "kbt") }
            let (p, q) = if k == 0 { (b - 0.09, b - 0.04) } else { (a + 0.04, a + 0.09) };
            self.b(w, "Trim", p, q, o + 0.05, o + 0.11, z + 0.9, z + 1.35);
        }
    }
    fn lamp(&mut self, w: &Wall, u: f64, o: f64, z: f64) { self.bx(w, "Dark", u - 0.05, u + 0.05, o, o + 0.16, z + 0.28, z + 0.34, ""); self.bx(w, "Trim", u - 0.09, u + 0.09, o + 0.08, o + 0.26, z - 0.08, z + 0.28, "") }
    fn planter(&mut self, w: &Wall, u0: f64, u1: f64, o0: f64, o1: f64, hh: f64) {
        let z = 0.08;
        if self.m.l == 2 { // the stone front, and the same plants as one leaning face each
            self.q(w, "Base", u0, u1, o1, z, z + hh);
            let (l, o, mut t) = (u1 - u0, (o0 + o1) / 2.0, Dice::at(w.at(u0, o0, z)));
            let face = |me: &mut Self, mat: &str, a: f64, b: f64, h: f64| me.lean(w, mat, a, b, [o1, z + hh], [o - 0.1, z + hh + h * 0.9]);
            if l < 1.8 { let (h, m) = (t.u(0.4, 0.6), t.of(&["Green", "Green2"])); face(self, m, u0, u1, h); return }
            let v = t.u(0.35, 0.65);
            let (h0, h1, a, turn) = (t.u(0.45, 0.62), t.u(0.3, 0.42), t.n(2), t.f() >= 0.5);
            let (m0, m1) = (["Green", "Green2"][a], ["Bloom", "Green"][a]);
            let m = u0 + l * v;
            // (near, the split is measured from the left and the two drifts may then swap ends)
            if turn { face(self, m1, u0, m, h1); face(self, m0, m, u1, h0) } else { face(self, m0, u0, m, h0); face(self, m1, m, u1, h1) }
            return;
        }
        self.bx(w, "Base", u0, u1, o0, o1, z, z + hh, "bt"); self.bx(w, "Lawn", u0, u1, o0, o1, z + hh - 0.02, z + hh, "bflrk");
        let l = u1 - u0;
        if l < 0.5 { return }
        let (o, mut t) = ((o0 + o1) / 2.0, Dice::at(w.at(u0, o0, z)));
        let (p, q) = (w.at(u0 + 0.06, o, z + hh - 0.04), w.at(u1 - 0.06, o, z + hh - 0.04));
        let r = (o1 - o0) * 0.44;
        if l < 1.8 { let (h, m) = (t.u(0.4, 0.6), t.of(&["Green", "Green2"])); self.drift(p, q, r, h, m); return }
        let m = lerp(p, q, t.u(0.35, 0.65));
        let (h0, h1, a) = (t.u(0.45, 0.62), t.u(0.3, 0.42), t.n(2));
        let (p, q) = if t.f() < 0.5 { (p, q) } else { (q, p) };
        self.drift(p, m, r, h0, ["Green", "Green2"][a]); self.drift(m, q, r, h1, ["Bloom", "Green"][a]);
    }
    /// What stands in the window: figures in clothes, shelves of goods, a table with a lamp.
    fn display(&mut self, w: &Wall, u: f64, o: f64, z: f64, t: i32, wd: f64) {
        let it = |k: i32| ITEMS[k.rem_euclid(4) as usize];
        match t % 3 {
            0 => for (q, c) in [(-0.24, it(t)), (0.24, it(t + 1))] {
                let v = u + q;
                self.bx(w, c, v - 0.15, v + 0.15, o - 0.36, o - 0.18, z + 0.12, z + 1.2, "kb"); self.bx(w, "Wood", v - 0.08, v + 0.08, o - 0.35, o - 0.2, z + 1.24, z + 1.46, "kb"); self.bx(w, "Dark", v - 0.12, v + 0.12, o - 0.4, o - 0.14, z, z + 0.12, "kb");
            },
            1 => for (i, y) in [0.0, 0.62, 1.24].into_iter().enumerate() {
                self.b(w, "Wood", u - wd * 0.4, u + wd * 0.4, o - 0.5, o - 0.15, z + y, z + y + 0.06);
                for q in 0..3 { let (e, v) = (0.24 + 0.1 * ((t + q) % 3) as f64, u - wd * 0.32 + wd * 0.24 * q as f64); self.bx(w, it(t + q + i as i32), v, v + 0.19, o - 0.42, o - 0.22, z + y + 0.06, z + y + 0.06 + e, "kblr") }
            },
            _ => {
                self.b(w, "Wood", u - wd * 0.36, u + wd * 0.36, o - 0.48, o - 0.14, z + 0.5, z + 0.58); self.bx(w, "Dark", u - 0.06, u + 0.06, o - 0.36, o - 0.26, z, z + 0.5, "kbt");
                for (q, i) in [(-0.26, -2), (0.0, 0), (0.26, 2)] { self.bx(w, it(t + i), u + q - 0.1, u + q + 0.1, o - 0.4, o - 0.2, z + 0.58, z + 0.8 + if i == 0 { 0.15 } else { 0.0 }, "kb") }
                self.bx(w, "Trim", u - 0.2, u + 0.2, o - 0.42, o - 0.12, z + 1.55, z + 1.75, "");
            }
        }
    }
    /// A shopfront between two piers: sill, a lit window with goods in it, a clear top light, a door in a strong colour.
    fn shop(&mut self, w: &Wall, a: f64, b: f64, k: i32, doorm: &str) {
        let (o, dw, left, t1, zf) = (-self.rg(), 1.2, k % 2 == 0, 2.62, self.zf());
        let da = if left { a + 0.15 } else { b - 0.15 - dw };
        let db = da + dw;
        let (ga, gb) = if left { (db + 0.12, b) } else { (a, da - 0.12) };
        let p = o - 0.04;
        self.gl(w, "Shop", a, b, p, t1, zf, zf + 1.0); self.gl(w, "Shop", da - 0.15, db + 0.15, p, 0.08, t1, zf + 1.0);
        self.door(w, (da + db) / 2.0, o + 0.02, 0.08, dw - 0.1, 2.35, doorm, 1); self.bx(w, "Dark", a, b, p, o + 0.1, t1 - 0.03, t1 + 0.08, "klr");
        self.way_in(w, (da + db) / 2.0, o + 0.02, 2);
        if gb - ga < 0.6 { self.gl(w, "Shop", ga, gb, p, 0.08, t1, zf + 1.0); return }
        if self.m.l == 2 { self.gl(w, "Shop", ga, gb, o - 0.3, 0.55, t1, zf + 1.0); self.q(w, "Wood", ga, gb, o + 0.12, 0.08, 0.55); return }
        self.bx(w, "Wood", ga, gb, p - 0.1, o + 0.12, 0.08, 0.55, "kb"); self.q(w, "Lit", ga, gb, o - 0.62, 0.55, t1); self.jamb(w, "Lit", ga, gb, o, 0.62, 0.55, t1 - 0.02, "Wood");
        if !self.m.near() { return }
        let n = rnd_i((gb - ga) / 1.45).max(1);
        let wd = (gb - ga) / n as f64;
        for q in 0..=n { let u = (ga + wd * q as f64).max(ga + 0.05).min(gb - 0.05); self.bx(w, "Dark", u - 0.045, u + 0.045, p, o + 0.1, 0.55, zf, "kbt") }
        for q in 0..n { self.display(w, ga + wd * (q as f64 + 0.5), o, 0.55, k * 2 + q, wd) }
    }
    /// A plain board over a shop: the game writes the tenant's name on it.
    fn sign(&mut self, w: &Wall, a: f64, b: f64, mat: &str) {
        let (z0, z1) = (self.zf() + 0.08, GH - BB - 0.06);
        if b - a < 0.8 { return }
        if self.m.l == 2 { self.q(w, mat, a, b, 0.12, z0, z1) } else { self.b(w, mat, a, b, 0.0, 0.1, z0, z1) }
        if b - a < 1.6 { return }
        let p = w.at((a + b) / 2.0, if self.m.l == 2 { 0.12 } else { 0.1 }, 0.0);
        self.info.boards.push(Board { x: p[0], y: p[1], z: (z0 + z1) / 2.0, face: w.o[1].atan2(w.o[0]), w: b - a, h: z1 - z0 });
    }
    /// Striped canvas; c0 or c1 carries it round the corner on a mitre.
    fn awning(&mut self, w: &Wall, a: f64, b: f64, mat: &str, c0: bool, c1: bool) {
        let (z, out, l) = (self.zf() - 0.05, 1.0, self.m.l);
        let zl = z - 0.85;
        let mut n = rnd_i((b - a) / 0.62).max(3);
        n += 1 - n % 2;
        let far = if mat == "Accent" { "AwnA" } else { "AwnT" }; // the two stripes seen from afar
        if l == 2 { n = 1 }
        for q in 0..n {
            let m = if l == 2 { far } else if q % 2 == 0 { mat } else { "Trim" };
            let (u0, u1) = (a + (b - a) * q as f64 / n as f64, a + (b - a) * (q + 1) as f64 / n as f64);
            self.m.quad(m, w.at(u0, out, zl), w.at(u1, out, zl), w.at(u1, 0.02, z), w.at(u0, 0.02, z));
            if l == 0 { self.m.quad(m, w.at(u1, out - 0.02, zl - 0.05), w.at(u0, out - 0.02, zl - 0.05), w.at(u0, 0.02, z - 0.06), w.at(u1, 0.02, z - 0.06)); self.bx(w, m, u0, u1, out - 0.03, out, zl - 0.26, zl + 0.01, "tlr") }
            else { self.q(w, m, u0, u1, out, zl - 0.26, zl) }
        }
        for (u, s, c) in [(a, 1.0, c0), (b, -1.0, c1)] {
            if c { // two stripes fan out to the mitre
                for (q, m) in [(0, "Trim"), (1, mat)] {
                    let f = |t: f64| u - s * out * t;
                    let (v0, v1) = if l == 2 { (f(0.0), f(1.0)) } else { (f(q as f64 / 2.0), f((q + 1) as f64 / 2.0)) };
                    if l == 2 && q > 0 { continue }
                    let m = if l == 2 { far } else { m };
                    let t = [w.at(v0, out, zl), w.at(v1, out, zl), w.at(u, 0.02, z)];
                    self.side(m, &t, s < 0.0);
                    if l == 0 { self.side(m, &t.map(|p| [p[0], p[1], p[2] - 0.05]), s > 0.0); self.bx(w, m, v0.min(v1), v0.max(v1), out - 0.03, out, zl - 0.26, zl + 0.01, "tlr") }
                    else { self.q(w, m, v0.min(v1), v0.max(v1), out, zl - 0.26, zl) }
                }
            } else {
                // the cheek: canvas has two sides
                let t = [w.at(u, 0.02, z), w.at(u, 0.02, z - 0.06), w.at(u, out, zl - 0.05), w.at(u, out, zl)];
                if l == 0 { self.side(mat, &t, s < 0.0); self.side(mat, &t, s > 0.0) }
            }
        }
    }
    /// The way up to the homes: a tall timber portal. Under a wall with balconies it ends below them.
    fn lobby(&mut self, w: &Wall, a: f64, b: f64, under: bool) {
        let top = if under { GH - 0.16 } else { GH + 0.32 };
        let (r, zf, m) = (self.rg(), self.zf(), (a + b) / 2.0);
        self.gl(w, "Shop", a, b, -r, 0.08, zf, zf + 1.0); self.door(w, m, -r + 0.06, 0.08, 1.9, 2.4, "Wood", 2);
        self.way_in(w, m, -r + 0.06, 0);
        let (c, e) = (a.max(m - 1.65), b.min(m + 1.65));
        for (p, q) in [(a, c), (e, b)] { if q - p > 0.05 { self.bx(w, "Base", p, q, -r, 0.0, 0.08, zf, "kbt") } }
        self.bx(w, "Timber", c, c + 0.24, -r, 0.42, 0.08, top - 0.02, "kb"); self.bx(w, "Timber", e - 0.24, e, -r, 0.42, 0.08, top - 0.02, "kb"); self.b(w, "Timber", c, e, -r, 0.55, top - 0.27, top);
        self.b(w, "Timber", c + 0.24, e - 0.24, -r, 0.95, 2.85, 3.05); self.gl(w, "Glass", c + 0.24, e - 0.24, 0.05, 3.05, top - 0.27, GH);
        if self.m.near() { self.lamp(w, c - 0.16, 0.0, 2.3); self.lamp(w, e + 0.16, 0.0, 2.3) }
    }
    /// Notes a door for the game; a low rank comes first.
    fn way_in(&mut self, w: &Wall, u: f64, o: f64, rank: u8) { let p = w.at(u, o, 0.0); self.ways.push((rank, [p[0], p[1]])) }
    /// One home, two bays wide: a door, a small window, a timber bay window, a strip of front garden. Gives back where its steps go.
    fn home(&mut self, w: &Wall, a: f64, b: f64, right: bool) -> (f64, f64) {
        let (r, zf, zd, dw, l) = (self.rg(), self.zf(), 0.68, 1.15, b - a);
        let f = |p: f64, q: f64| if right { (b - q, b - p) } else { (a + p, a + q) };
        self.q(w, "Wall", a, b, -r, 0.08, zf);
        let (p, q) = f(0.2, 0.2 + dw);
        self.gl(w, "Glass", p + 0.05, q - 0.05, -r + 0.015, zd, zd + 2.2, zf); self.bx(w, "Accent", p + 0.15, q - 0.15, -r, -r + 0.05, zd + 0.35, zd + 1.3, "kblr"); self.gl(w, "Glass", p, q, -r + 0.03, 3.26, zf - 0.08, zf);
        self.door(w, (p + q) / 2.0, -r + 0.05, zd, dw - 0.1, 2.2, "Accent", 1); self.way_in(w, (p + q) / 2.0, -r + 0.05, 1);
        let mut s0 = 0.2 + dw + 0.5;
        if l - s0 > 4.2 {
            let (p, q) = f(s0, s0 + 1.05);
            self.gl(w, "Glass", p, q, -r + 0.03, 1.35, 3.4, zf); self.b(w, "Trim", p - 0.1, q + 0.1, -r, -r + 0.16, 1.23, 1.35); self.b(w, "Trim", p - 0.1, q + 0.1, -r, -r + 0.1, 3.4, 3.5);
            for u in [p, q] { self.bx(w, "Dark", u - 0.04, u + 0.04, -r, -r + 0.1, 1.35, 3.4, "kbt") }
            s0 += 1.5;
        }
        let (p, q) = f(s0, l - 0.25);
        if q - p > 1.0 { // the bay window
            let (t0, t1) = (0.85, 3.58);
            if self.m.l == 2 { self.q(w, "Timber", p, q, 0.1, t0, t1); self.gl(w, "Glass", p + 0.25, q - 0.25, 0.16, t0 + 0.25, t1 - 0.4, zf) } else {
            self.b(w, "Timber", p, q, -r, 0.12, t0, t0 + 0.2); self.b(w, "Timber", p - 0.05, q + 0.05, -r, 0.18, t1 - 0.16, t1);
            for u in [p, q - 0.16] { self.bx(w, "Timber", u, u + 0.16, -r, 0.1, t0 + 0.2, t1 - 0.16, "kbt") }
            self.gl(w, "Glass", p + 0.16, q - 0.16, -0.06, t0 + 0.2, t1 - 0.16, zf);
            let n = rnd_i((q - p) / 1.3).max(1);
            for u in 1..n { let c = p + (q - p) * u as f64 / n as f64; self.bx(w, "Timber", c - 0.05, c + 0.05, -0.06, 0.06, t0 + 0.2, t1 - 0.16, "kbt") }
            self.bx(w, "Panel", p + 0.1, q - 0.1, -r, -0.05, 0.08, t0, "kbt");
            }
        }
        let (p, q) = f(1.75, l - 0.1);
        if q - p > 0.8 { self.planter(w, p, q, 0.02, 0.46, 0.42) }
        f(0.08, 0.32 + dw)
    }
    fn stoop(&mut self, w: &Wall, p: f64, q: f64) {
        let r = self.rg();
        if self.m.l == 2 { self.skin(w, "Base", p, q, -r, 0.4, 0.08, 0.5, "ft") } else { for k in 0..3 { self.bx(w, "Base", p, q, -r, -r + 0.27 * (k + 1) as f64, 0.08 + 0.2 * (2 - k) as f64, 0.08 + 0.2 * (3 - k) as f64, "kb") } }
        self.b(w, "Timber", p - 0.1, q + 0.1, -r, 0.42, 3.04, 3.16);
        for u in [p + 0.05, q - 0.05] { self.bx(w, "Timber", u - 0.05, u + 0.05, -r, 0.3, 2.86, 3.04, "kt") }
    }
    /// The front in shares of two bays; one share is split to make room for the lobby.
    fn shares(&self, n: i32, s: usize) -> Vec<(i32, i32, Unit)> {
        use Unit::*;
        let (odd, gr) = (n % 2 == 1, self.gr);
        let mut g: Vec<(i32, i32)> = vec![];
        if odd && s == 0 { g.push((0, 1)) }
        g.extend(((odd && s == 0) as i32..n - 1).step_by(2).map(|q| (q, q + 2)));
        if odd && s == 1 { g.push((n - 1, n)) }
        let want = gr == 1 && (s == 0) == (self.nx >= 4) || gr >= 2 && s == 1;
        let all = |g: &[(i32, i32)]| g.iter().map(|q| (q.0, q.1, Shop)).collect::<Vec<_>>();
        if !want { return all(&g) }
        if odd { return g.iter().map(|q| (q.0, q.1, if q.1 - q.0 == 1 { Lobby } else { Shop })).collect() }
        if gr == 1 && s == 0 && g.len() == 2 { return vec![(0, 1, Lobby), (1, 2, Shop), (2, 4, Shop)] }
        if g.len() == 1 { return vec![(0, 2, Shop)] }
        let mut p = if gr == 1 && g.len() > 2 { g.len() / 2 } else { g.len() - 1 };
        if g.len() % 2 == 0 && gr == 1 && s == 0 { p = p.saturating_sub(1) }
        let (a, b) = g[p];
        let mut out = all(&g[..p]);
        out.extend(if gr >= 2 { [(a, a + 1, Shop), (a + 1, b, Lobby)] } else { [(a, a + 1, Lobby), (a + 1, b, Shop)] });
        out.extend(all(&g[p + 1..]));
        out
    }
    fn ground(&mut self) {
        let (x0, y0, x1, y1, nx, ny, gr) = (self.x0, self.y0, self.x1, self.y1, self.nx, self.ny, self.gr);
        self.m.bx("Paving", -self.w / 2.0, -self.d / 2.0, 0.0, self.w / 2.0, self.d / 2.0, 0.08, "b");
        let (r, zf, cut) = (self.rg(), self.zf(), gr == 2);
        for (s, (w, n, p)) in [(Wall::new([x0, y0], [1.0, 0.0]), nx, self.px), (Wall::new([x1, y0], [0.0, 1.0]), ny, self.py)].into_iter().enumerate() {
            let l = n as f64 * p;
            self.fascia(&w, l);
            let (lo, hi) = if s == 0 { (0.0, l - if cut { CH } else { 0.0 }) } else { (if cut { CH } else { r }, l) };
            if self.m.near() { self.m.quad("Trim", w.at(lo, -r, zf - 0.01), w.at(hi, -r, zf - 0.01), w.at(hi, 0.0, zf - 0.01), w.at(lo, 0.0, zf - 0.01)) }
            let mut g = self.shares(n, s);
            if gr >= 3 { for q in &mut g { if q.2 == Unit::Shop { q.2 = Unit::Home } } }
            let mut stoops: Vec<(f64, f64, i32)> = vec![];
            if cut { self.pier(&w, if s == 0 { l - CH - 0.2 } else { CH + 0.2 }, 0.4, r + 0.05) }
            let count = g.len();
            for (k, &(k0, k1, what)) in g.iter().enumerate() {
                let ks = k as i32 + s as i32;
                let (u0, u1) = (k0 as f64 * p, k1 as f64 * p);
                let a = if k0 > 0 { u0 + PW / 2.0 } else if cut && s == 1 { CH + 0.4 } else { CP };
                let b = if k1 < n { u1 - PW / 2.0 } else if cut && s == 0 { l - CH - 0.4 } else { l - CP };
                if k0 > 0 { self.pier(&w, u0, PW, r + 0.05) }
                match what {
                    Unit::Lobby => { let under = self.hh(if s == 0 { k0 } else { nx - 1 }, if s == 0 { 0 } else { k0 }) > 0; self.lobby(&w, a, b, under); continue }
                    Unit::Home => {
                        let right = k % 2 == 0 && k + 1 < count;
                        let (p, q) = self.home(&w, a, b, right);
                        match stoops.last_mut() { Some(t) if t.2 == k as i32 - 1 && !right => t.1 = q, _ => stoops.push((p, q, if right { k as i32 } else { -9 })) }
                        if right && self.m.near() { self.lamp(&w, b + PW / 2.0, 0.0, 2.35) }
                        continue;
                    }
                    Unit::Shop => {}
                }
                let (c0, c1) = (if k0 > 0 { u0 + 0.25 } else { 0.3 }, if k1 < n { u1 - 0.25 } else { l - 0.3 });
                let (at0, at1) = (cut && s == 1 && k0 == 0, cut && s == 0 && k1 == n);
                if gr == 1 {
                    self.shop(&w, a, b, ks, "Accent"); self.sign(&w, c0, c1, "Timber"); self.b(&w, "Accent", c0, c1, 0.0, 1.05, zf - 0.16, zf - 0.04); self.b(&w, "Dark", c0, c1, 1.05, 1.08, zf - 0.2, zf);
                    for u in [c0 + 0.1, c1 - 0.1] { self.bx(&w, "Dark", u - 0.04, u + 0.04, 0.0, 0.9, zf - 0.24, zf - 0.16, "kt") }
                    if k0 > 0 { self.planter(&w, u0 - 0.75, u0 + 0.75, 0.06, 0.46, 0.5); if self.m.near() { self.lamp(&w, u0, 0.0, 2.2) } }
                } else {
                    self.shop(&w, a, b, ks, "Wood");
                    self.awning(&w, if at0 { 0.0 } else { c0 }, if at1 { l } else { c1 }, "Accent", at0, at1);
                    self.sign(&w, c0 + 0.4 + if at0 { 1.0 } else { 0.0 }, c1 - 0.4 - if at1 { 1.0 } else { 0.0 }, "Timber");
                    if b - a > 4.5 && ks % 2 != 0 { // a table of plants outside
                        let m = (a + b) / 2.0;
                        self.bx(&w, "Wood", m - 1.1, m + 1.1, -0.45, 0.4, 0.62, 0.86, ""); self.bx(&w, "Lawn", m - 1.0, m + 1.0, -0.38, 0.33, 0.86, 0.88, "bk");
                        for q in [-0.95, 0.85] { self.bx(&w, "Wood", m + q, m + q + 0.1, -0.4, 0.35, 0.08, 0.62, "bt") }
                        if self.m.near() { for q in 0..6 { self.bush(w.at(m - 0.85 + 0.34 * q as f64, -0.02, 0.84), w.d, [0.2, 0.2], 0.24, ["Green2", "Bloom", "Green"][q % 3], &BUSH, false) } }
                    }
                }
            }
            for (p, q, _) in stoops { self.stoop(&w, p, q) }
        }
        // back and side: dark framed windows as wide as the bays above, one service door and one louvred bay on the back
        for (w, n, p) in [(Wall::new([x1, y1], [-1.0, 0.0]), nx, self.px), (Wall::new([x0, y1], [0.0, -1.0]), ny, self.py)] {
            self.fascia(&w, n as f64 * p);
            let back = w.d[0] != 0.0;
            for k in 1..n { self.pier(&w, k as f64 * p, 0.42, 0.3) }
            for k in 0..n {
                let (a, b) = (k as f64 * p + if k > 0 { 0.21 } else { CP }, (k + 1) as f64 * p - if k < n - 1 { 0.21 } else { CP });
                let m = (a + b) / 2.0;
                self.q(&w, "Panel", a, b, -0.22, 0.08, zf);
                if back && k == (n - 1).min(1) {
                    if self.m.l == 2 { continue }
                    self.bx(&w, "Dark", a + 0.15, b - 0.15, -0.22, -0.16, 0.08, zf - 0.2, "kb");
                    for q in 0..8 { let z = 0.2 + q as f64 * 0.36; self.b(&w, "Base", a + 0.25, b - 0.25, -0.16, -0.08, z, z + 0.24) }
                    continue;
                }
                if back && k == if n > 2 { 2 } else { 0 } { self.door(&w, m - 0.3, -0.17, 0.08, 1.3, 2.3, "Accent", 1); self.b(&w, "Dark", m - 1.2, m + 0.6, -0.22, 0.45, 2.62, 2.74); if self.m.near() { self.lamp(&w, m + 0.75, -0.22, 2.1) } continue }
                let h = (b - a) / 2.0 - 0.35;
                self.gl(&w, "Glass", m - h, m + h, -0.19, 1.05, 2.95, zf); self.b(&w, "Dark", m - h - 0.1, m + h + 0.1, -0.22, -0.04, 0.93, 1.05); self.b(&w, "Dark", m - h - 0.1, m + h + 0.1, -0.22, -0.04, 2.95, 3.07);
                let c = rnd_i(h / 0.62).max(1);
                for q in 0..=c { let u = m - h - 0.05 + (2.0 * h + 0.1) * q as f64 / c as f64; self.bx(&w, "Dark", u - 0.05, u + 0.05, -0.22, -0.08, 1.05, 2.95, "kbt") }
            }
        }
        let q = CP.max(r + 0.05);
        for (x, y, a, b) in [(x0, y0, CP, q), (x1 - if gr != 2 { CP } else { q }, y0, CP, q), (x1 - q, y1 - CP, q, CP), (x0, y1 - CP, CP, CP)] {
            if cut && x > 0.0 && y < 0.0 { continue }
            self.m.bx("Base", x, y, 0.08, x + a, y + b, zf, "bt"); if self.m.near() { self.m.bx("Dark", x - 0.04, y - 0.04, 0.08, x + a + 0.04, y + b + 0.04, 0.4, "b") }
        }
        if cut { self.corner() }
    }
    /// The corner is cut: the main shop door stands under the awning that wraps it, and a flat timber clock board marks it above.
    fn corner(&mut self) {
        let (x1, y0, zf, s) = (self.x1, self.y0, self.zf(), 0.5f64.sqrt());
        let w = Wall::new([x1 - CH, y0], [s, s]);
        let l = CH * 2f64.sqrt();
        self.gl(&w, "Shop", 0.0, l, -0.1, 0.08, zf, zf + 1.0); self.door(&w, l / 2.0, -0.04, 0.08, 1.7, 2.4, "Accent", 2); self.bx(&w, "Dark", 0.0, l, -0.1, 0.04, 2.62, 2.74, "klr");
        for u in [0.3, l - 0.3] { self.bx(&w, "Dark", u - 0.05, u + 0.05, -0.1, 0.04, 0.08, zf, "kbt") }
        self.way_in(&w, l / 2.0, -0.04, 1);
        self.m.poly("Trim", &[[x1 - CH, y0, zf - 0.01], [x1, y0 + CH, zf - 0.01], [x1, y0, zf - 0.01]]);
        let w = Wall::new([x1, y0], [s, s]);
        let (z, hh) = (GH - 0.42, 2.15);
        self.bx(&w, "Timber", -0.85, 0.85, 0.2, 0.42, z, z + 0.2, ""); self.bx(&w, "Timber", -0.85, 0.85, 0.2, 0.42, z + hh - 0.2, z + hh, "");
        for u in [-0.85, 0.65] { self.bx(&w, "Timber", u, u + 0.2, 0.2, 0.42, z + 0.2, z + hh - 0.2, "bt") }
        self.bx(&w, "Accent", -0.65, 0.65, 0.24, 0.36, z + 0.2, z + hh - 0.2, "");
        let zc = z + hh / 2.0;
        let n = self.m.pick(24, 10, 6);
        for (mat, r, o) in [("Dark", 0.7, 0.39), ("Trim", 0.6, 0.42)] {
            let p: Vec<V3> = (0..n).map(|q| { let t = 2.0 * PI * q as f64 / n as f64; w.at(t.cos() * r, o, zc + t.sin() * r) }).collect();
            self.m.poly(mat, &p);
        }
        self.b(&w, "Dark", -0.03, 0.03, 0.42, 0.45, zc - 0.02, zc + 0.48); self.b(&w, "Dark", 0.0, 0.34, 0.42, 0.45, zc - 0.03, zc + 0.04);
    }
}
