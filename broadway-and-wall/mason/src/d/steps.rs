//! GARDEN STEPS, after Via Verde, the Bronx, 2012, in the brick of the streets round it: one block that fills its lot,
//! with upright strips of windows between brick piers, glazed bays that stand out of it, and in its upper half a stair of
//! planted terraces. Everything stands on one grid of bays; a cell of the grid is so many storeys high, and walls, corners
//! and roofs are read off that.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};

const FL: f64 = 3.55;
const GH: f64 = 4.3; // the ground floor
const PV: f64 = 0.08; // the top of the paving
const PAR: f64 = 1.35; // the parapet of the roof
const LOW: f64 = 0.62; // and of a terrace, with a rail on it
const TH: f64 = 0.3; // their thickness
const REC: f64 = 0.26; // how deep glass sits
const SILL: f64 = 0.8;
const HEAD: f64 = 2.8;
const MF: f64 = 0.7; // from the lot line to the wall: the two fronts, the two other sides
const MB: f64 = 0.4;
const OUT: f64 = 0.5; // how far a glazed bay stands out
const CH: f64 = 1.9; // the cut corner of the market
type Rect4 = (i32, i32, i32, i32); // i0, i1, j0, j1
/// along, outward: south, east, north, west
const DIRS: [([i32; 2], [i32; 2]); 4] = [([1, 0], [0, -1]), ([0, 1], [1, 0]), ([-1, 0], [0, 1]), ([0, -1], [-1, 0])];
/// Chance for one piece, seeded by where it stands: a piece that one level of detail leaves out never moves another.
struct Dice(u64);
impl Dice {
    fn at(p: V3) -> Dice { let mut d = Dice(p.iter().fold(9, |h, v| (h ^ ((v * 50.0).round() as i64 as u64)).wrapping_mul(0x0000_0100_0000_01b3).rotate_left(23))); d.f(); d }
    fn f(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let v = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((v ^ (v >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn u(&mut self, a: f64, b: f64) -> f64 { a + (b - a) * self.f() }
}
fn rnd(x: f64) -> i32 { round_even(x) as i32 }
/// The height of a floor's own level.
fn zf(f: i32) -> f64 { if f < 1 { PV } else { GH + FL * (f - 1) as f64 } }
/// How many bays a side has. A long one has an odd number, so that one bay is its middle; a very long one is three such
/// sides in a row.
fn bays(l: f64) -> i32 {
    let odd = |l: f64| 2 * rnd((l / 3.9 - 1.0) / 2.0) + 1;
    match rnd(l / 3.9) { n if n < 9 => n.max(if l > 7.2 { 3 } else { 2 }), _ if l > 104.0 => 3 * odd(l / 3.0), _ => odd(l) }
}
/// Neighbours that `ok` takes and that are the `same`, together: from, to.
fn spans(n: usize, ok: impl Fn(usize) -> bool, same: impl Fn(usize, usize) -> bool) -> Vec<(usize, usize)> {
    let mut v: Vec<(usize, usize)> = vec![];
    for k in (0..n).filter(|k| ok(*k)) { match v.last_mut() { Some(s) if s.1 == k && same(s.0, k) => s.1 += 1, _ => v.push((k, k + 1)) } }
    v
}
/// A wall in its own measures: u along it, o out of it, z up.
#[derive(Clone, Copy)]
struct Wall { a: V2, d: V2, o: V2 }
impl Wall {
    fn at(&self, u: f64, o: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o, z] }
}
/// What a bay of wall is: an upright strip of windows with panels between them, a glazed bay that stands out, or at the
/// two quiet sides windows in plain brick.
#[derive(Clone, Copy, PartialEq, Debug)]
enum K { Strip, Bay, Quiet }
/// A straight stretch of wall: its bays in order, where each begins, from which floor to which it shows.
struct Run { di: usize, w: Wall, c: Vec<(i32, i32)>, us: Vec<f64>, lo: i32, hi: Vec<i32>, k: Vec<K> }

struct B<'a> {
    m: &'a mut Mesh, info: Info, ways: Vec<(u8, V2)>,
    w: f64, d: f64, n: i32, sh: u8, gr: u8,
    xs: Vec<f64>, ys: Vec<f64>, nx: i32, ny: i32, h: Vec<i32>,
    runs: Vec<Run>,
    /// how many floors are of stone
    base: i32,
    /// 0 an ordinary building, up to 3 a whole block: the more there is of it, the less each window gets
    busy: u8,
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    m.soft.push("Green".into());
    let n = lot.floors.max(1) as i32;
    let mut b = B { m, info: Info::default(), ways: vec![], w: lot.w, d: lot.d, n, sh: lot.shape, gr: lot.ground, xs: vec![], ys: vec![], nx: 0, ny: 0, h: vec![], runs: vec![], base: if n >= 14 { 3 } else if n >= 8 { 2 } else { 1 }, busy: 0 };
    b.mass();
    b.find_runs();
    b.choose();
    // how much wall there is; what stands along the foot of each stretch, doors or a terrace, counts for two floors more
    let all: i32 = b.runs.iter().map(|r| r.hi.iter().map(|h| h - r.lo + 2).sum::<i32>()).sum();
    b.busy = [500, 900, 2700].iter().filter(|n| all > **n).count() as u8;
    for r in 0..b.runs.len() { b.wall(r) }
    b.roofs();
    b.ground();
    b.ways.sort_by_key(|w| w.0);
    b.info.doors = b.ways.iter().map(|w| w.1).collect();
    b.info.area = b.area();
    b.info.pave = PV;
    b.info.foot = crate::Foot { floors: b.base as u32, z: zf(b.base), each: FL };
    b.info
}

impl B<'_> {
    // ---------------------------------------------------------------- the massing
    fn hh(&self, i: i32, j: i32) -> i32 { if i >= 0 && i < self.nx && j >= 0 && j < self.ny { self.h[(i * self.ny + j) as usize] } else { -1 } }
    /// One block, filled from end to end. It stands plain up to its cornice, or its upper half climbs in small steps: from
    /// one end, or from both alike. It climbs along the street; on a narrow or very deep lot, away from it.
    fn mass(&mut self) {
        let (lx, ly, n) = (self.w - MB - MF, self.d - MF - MB, self.n);
        let even = |from: f64, l: f64| { let k = bays(l); (0..=k).map(|i| from + l * i as f64 / k as f64).collect::<Vec<f64>>() };
        (self.xs, self.ys) = (even(-self.w / 2.0 + MB, lx), even(-self.d / 2.0 + MF, ly));
        (self.nx, self.ny) = (self.xs.len() as i32 - 1, self.ys.len() as i32 - 1);
        self.h = vec![n; (self.nx * self.ny) as usize];
        if self.sh == 2 { return }
        let (wide, both) = (self.nx >= self.ny || self.nx > 4 && self.ny <= 2 * self.nx, self.sh == 3);
        let c = if wide { self.nx } else { self.ny };
        let room = if both && c > 3 { (c - (c * 2 / 5).max(2)) / 2 } else { c - (c * 2 / 5).max(1) };
        // every step is as high as the next, three floors at most, and all of them together at most half the building
        let s = (n / 2).min(room).min(if both { 4 } else { 6 }).max(1);
        let high = rnd(0.42 * n as f64 / s as f64).clamp(1, 3);
        let s = s.min(n / 2 / high).max(1);
        let deep = rnd(0.8 * room as f64 / s as f64).clamp(1, if c > 26 { 3 } else { 2 });
        for t in 0..(s * deep).min(c - 1) {
            let lv = n - high * (s - t / deep);
            for e in [Some(if wide { c - 1 - t } else { t }), (both && c > 3).then(|| if wide { t } else { c - 1 - t })].into_iter().flatten() {
                for q in 0..if wide { self.ny } else { self.nx } { let (i, j) = if wide { (e, q) } else { (q, e) }; self.h[(i * self.ny + j) as usize] = lv }
            }
        }
    }
    /// The flat roofs at this level as whole bay rectangles, the largest first.
    fn rects(&self, lv: i32) -> Vec<Rect4> {
        let (nx, ny) = (self.nx, self.ny);
        let mut used = vec![false; (nx * ny) as usize];
        let free = |used: &[bool], i: i32, j: i32| self.hh(i, j) == lv && !used[(i * ny + j) as usize];
        let mut out = vec![];
        if !self.h.contains(&lv) { return out }
        loop {
            let (mut best, mut most) = (None, 0.0);
            for i0 in 0..nx { for j0 in 0..ny {
                let mut j1 = ny;
                for i in i0..nx {
                    let mut j = j0;
                    while j < j1 && free(&used, i, j) { j += 1 }
                    j1 = j;
                    if j1 == j0 { break }
                    let a = (self.xs[i as usize + 1] - self.xs[i0 as usize]) * (self.ys[j1 as usize] - self.ys[j0 as usize]);
                    if a > most + 0.01 { most = a; best = Some((i0, i + 1, j0, j1)) }
                }
            } }
            let Some(q) = best else { return out };
            for i in q.0..q.1 { for j in q.2..q.3 { used[(i * ny + j) as usize] = true } }
            out.push(q);
        }
    }
    fn area(&self) -> f64 {
        let mut a = 0.0;
        for i in 0..self.nx { for j in 0..self.ny { a += (self.xs[i as usize + 1] - self.xs[i as usize]) * (self.ys[j as usize + 1] - self.ys[j as usize]) * self.hh(i, j) as f64 } }
        a
    }
    // ---------------------------------------------------------------- reading the walls
    /// What a bay's wall meets at floor f, on its left (-1) or right (1): 0 it goes on, 1 an outer corner, -1 an inner one.
    fn end(&self, di: usize, (i, j): (i32, i32), s: i32, f: i32) -> i32 {
        let (d, o) = DIRS[di];
        let p = (i + d[0] * s, j + d[1] * s);
        if self.hh(p.0, p.1) <= f { 1 } else if self.hh(p.0 + o[0], p.1 + o[1]) <= f { 0 } else { -1 }
    }
    fn find_runs(&mut self) {
        for (di, (d, o)) in DIRS.iter().enumerate() {
            let (n, m) = if d[0] != 0 { (self.nx, self.ny) } else { (self.ny, self.nx) };
            for line in 0..m {
                let mut c: Vec<(i32, i32)> = vec![];
                for t in 0..=n {
                    let s = if d[0] + d[1] > 0 { t } else { n - 1 - t };
                    let (i, j) = if d[0] != 0 { (s, line) } else { (line, s) };
                    if t < n && self.hh(i, j) > self.hh(i + o[0], j + o[1]).max(0) { c.push((i, j)); continue }
                    if c.is_empty() { continue }
                    let c = std::mem::take(&mut c);
                    let (i, j) = (c[0].0 as usize, c[0].1 as usize);
                    let a = match di { 0 => [self.xs[i], self.ys[j]], 1 => [self.xs[i + 1], self.ys[j]], 2 => [self.xs[i + 1], self.ys[j + 1]], _ => [self.xs[i], self.ys[j + 1]] };
                    let mut us = vec![0.0];
                    for q in &c { let l = if di % 2 == 0 { self.xs[q.0 as usize + 1] - self.xs[q.0 as usize] } else { self.ys[q.1 as usize + 1] - self.ys[q.1 as usize] }; us.push(us[us.len() - 1] + l) }
                    let lo = self.hh(c[0].0 + o[0], c[0].1 + o[1]).max(0);
                    let hi = c.iter().map(|q| self.hh(q.0, q.1)).collect();
                    self.runs.push(Run { di, w: Wall { a, d: [d[0] as f64, d[1] as f64], o: [o[0] as f64, o[1] as f64] }, k: vec![K::Strip; c.len()], c, us, lo, hi });
                }
            }
        }
    }
    /// Which bay is what. On the two fronts every third one from both ends towards the middle stands out, so a front is
    /// the same from left and right; in the middle of a long one three stand side by side over the way in.
    fn choose(&mut self) {
        for q in &mut self.runs {
            let n = q.k.len();
            let part = if n >= 27 && n % 6 == 3 { n / 3 } else { n };
            for k in 0..n {
                let i = (k % part).min(part - 1 - k % part);
                let middle = part >= 9 && i + 1 >= part / 2;
                q.k[k] = if q.di > 1 { K::Quiet } else if q.lo == 0 && q.us[k + 1] - q.us[k] > 3.0 && (middle || i % 3 == 1 && i + 3 <= part / 2 || part < 9 && i == 1) { K::Bay } else { K::Strip };
            }
        }
    }
    /// The opening of a bay: from, to.
    fn hole(&self, r: usize, k: usize) -> (f64, f64) {
        let q = &self.runs[r];
        let (c, p) = ((q.us[k] + q.us[k + 1]) / 2.0, q.us[k + 1] - q.us[k]);
        let h = match q.k[k] { K::Bay => p / 2.0 - 0.5, K::Strip => cl(p * 0.29, 0.5, 1.2), K::Quiet => cl(p * 0.22, 0.42, 0.85) };
        (c - h, c + h)
    }
    // ---------------------------------------------------------------- drawing on a wall
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, w.at((u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [w.d[0], w.d[1], 0.0], [-w.o[0], -w.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn q(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        if u1 - u0 < 1e-3 || z1 - z0 < 1e-3 { return }
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [0.0; 2])
    }
    #[allow(clippy::too_many_arguments)]
    fn gl(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64, top: f64) {
        if u1 - u0 < 0.05 { return }
        let e = if z0 >= GH - 0.51 { GH } else { 0.0 };
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[u0, z0 - e], [u1, z0 - e], [u1, z1 - e], [u0, z1 - e]], [self.w.max(self.d), (top - e).max(z1 - e)])
    }
    #[allow(clippy::too_many_arguments)]
    fn lid(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z: f64) { let p = [w.at(u0, o1, z), w.at(u1, o1, z), w.at(u1, o0, z), w.at(u0, o0, z)]; self.m.quad_uv(mat, p[0], p[1], p[2], p[3], p.map(|q| [q[0], q[1]]), [0.0; 2]) }
    /// Only the named faces of a box, whatever its size: front, left, right, top, bottom, and k the back. For the levels seen from afar.
    #[allow(clippy::too_many_arguments)]
    fn skin(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, faces: &str) {
        for f in faces.chars() {
            let p = match f {
                'f' => { self.q(w, mat, u0, u1, o1, z0, z1); continue }
                't' => { self.lid(w, mat, u0, u1, o0, o1, z1); continue }
                'k' => [w.at(u1, o0, z0), w.at(u0, o0, z0), w.at(u0, o0, z1), w.at(u1, o0, z1)],
                'l' => [w.at(u0, o0, z0), w.at(u0, o1, z0), w.at(u0, o1, z1), w.at(u0, o0, z1)],
                'b' => [w.at(u0, o0, z0), w.at(u1, o0, z0), w.at(u1, o1, z0), w.at(u0, o1, z0)],
                _ => [w.at(u1, o1, z0), w.at(u1, o0, z0), w.at(u1, o0, z1), w.at(u1, o1, z1)],
            };
            self.m.quad(mat, p[0], p[1], p[2], p[3]);
        }
    }
    /// The four inner sides of a pocket pushed `dp` into the wall between a and b.
    #[allow(clippy::too_many_arguments)]
    fn jamb(&mut self, w: &Wall, mat: &str, a: f64, b: f64, o: f64, dp: f64, z0: f64, z1: f64, sill: &str) {
        let (i, low) = (o - dp, self.m.l == 0 && self.busy < 3 || z0 < GH); // the soffit shows from below only
        let mut q = |m: &str, p: [V3; 4]| self.m.quad(m, p[0], p[1], p[2], p[3]);
        q(mat, [w.at(a, o, z0), w.at(a, i, z0), w.at(a, i, z1), w.at(a, o, z1)]);
        q(mat, [w.at(b, i, z0), w.at(b, o, z0), w.at(b, o, z1), w.at(b, i, z1)]);
        q(sill, [w.at(a, o, z0), w.at(b, o, z0), w.at(b, i, z0), w.at(a, i, z0)]);
        if low { q(mat, [w.at(a, i, z1), w.at(b, i, z1), w.at(b, o, z1), w.at(a, o, z1)]) }
    }
    // ---------------------------------------------------------------- the walls
    fn wall(&mut self, r: usize) {
        let (w, di, lo, n, hi) = { let q = &self.runs[r]; (q.w, q.di, q.lo, q.c.len(), q.hi.clone()) };
        for (a, b) in spans(n, |_| true, |a, b| hi[a] == hi[b]) { self.face(r, a, b); self.cap(r, a, b) }
        if lo > 0 { return }
        // stone lines over the ground floor and over the whole base; on a plain block one under its top floor or two
        let e = |i: usize, s: i32| if self.end(di, self.runs[r].c[i], s, 0) == 1 { 0.12 } else { 0.0 };
        let (p, q) = (-e(0, -1), self.runs[r].us[n] + e(n - 1, 1));
        for z in [Some(GH - 0.34), (self.base > 1).then(|| zf(self.base) - 0.14), (self.sh == 2 && self.n > 6).then(|| zf(self.n - (self.base - 1).max(1)) - 0.14)].into_iter().flatten() {
            match self.m.l { 0 => self.bx(&w, "Trim", p, q, 0.0, 0.12, z, z + 0.28, "k"), 1 => self.skin(&w, "Trim", p, q, 0.0, 0.12, z, z + 0.28, "ft"), _ => self.q(&w, "Trim", p, q, 0.13, z - 0.04, z + 0.32) }
        }
    }
    /// A stretch of wall of one height: brick piers from the ground floor to the parapet, and what stands between them.
    fn face(&mut self, r: usize, k0: usize, k1: usize) {
        let (w, lo, u0, u1, hi) = { let q = &self.runs[r]; (q.w, q.lo, q.us[k0], q.us[k1], q.hi[k0]) };
        let (f0, y, far, top) = (lo.max(1), if lo == 0 { GH - 0.2 } else { zf(lo) }, self.m.l == 2, zf(hi) + PAR);
        let zt = zf(hi) + if hi == self.n { PAR } else { LOW } - 0.12;
        let y1 = if lo == 0 && self.base > 1 { zf(self.base) } else { y }; // up to here it is of stone
        if far { self.q(&w, "Stone", u0, u1, 0.0, y, y1); self.q(&w, "WallF", u0, u1, 0.0, y1, zt) }
        let (mut u, s, t) = (u0, zf(f0) + if lo > 0 { 0.12 } else { SILL }, zf(hi - 1) + HEAD);
        for k in k0..k1 {
            let ((a, b), kind) = (self.hole(r, k), self.runs[r].k[k]);
            if kind == K::Bay { self.bay(&w, a, b, hi, top); continue }
            if f0 >= hi { continue }
            if !far { self.q(&w, "Stone", u, a, 0.0, y, y1); self.q(&w, "Wall", u, a, 0.0, y1, zt); self.q(&w, if y1 > y { "Stone" } else { "Wall" }, a, b, 0.0, y, s); self.q(&w, "Wall", a, b, 0.0, t, zt); u = b }
            self.strip(&w, a, b, f0, hi, lo > 0, kind == K::Quiet, top)
        }
        if !far { self.q(&w, "Stone", u, u1, 0.0, y, y1); self.q(&w, "Wall", u, u1, 0.0, y1, zt) }
    }
    /// Windows one above the other from floor f0 up to f1, two sashes wide, a panel between two floors (or brick). Their
    /// sides, their glass and the post in the middle are one piece over all floors.
    #[allow(clippy::too_many_arguments)]
    fn strip(&mut self, w: &Wall, a: f64, b: f64, f0: i32, f1: i32, door: bool, quiet: bool, top: f64) {
        let (l, m, fine) = (self.m.l, (a + b) / 2.0, self.m.l == 0 && self.busy < 2);
        let (s0, end) = (zf(f0) + if door { 0.12 } else { SILL }, zf(f1 - 1) + HEAD);
        if l == 2 {
            let g = if quiet { 0.12 } else { 0.06 };
            self.gl(w, "Glass", a + g, b - g, 0.05, s0 + 0.1, end - 0.3, top);
            for f in f0 + 1..f1 { self.q(w, if quiet { "WallF" } else { "PanelF" }, a, b, 0.1, zf(f - 1) + HEAD - 0.3, zf(f) + SILL + 0.1) }
            return;
        }
        let y1 = if door || self.base < 2 { s0 } else { zf(self.base).min(end) }; // (of stone up to here)
        for (mat, z0, z1) in [("Stone", s0, y1), ("Wall", y1, end)] { if z1 > z0 { for (p, q) in [([a, 0.0], [a, -REC]), ([b, -REC], [b, 0.0])] { self.m.quad(mat, w.at(p[0], p[1], z0), w.at(q[0], q[1], z0), w.at(q[0], q[1], z1), w.at(p[0], p[1], z1)) } } }
        // (without sills and soffits the glass goes on behind the wall)
        if fine { self.gl(w, "Glass", a, b, -REC, s0, end, top) } else { self.gl(w, "Glass", a, b, -REC, s0 - 0.2, end + 0.35, top) }
        if l == 0 { self.bx(w, "Frame", m - 0.06, m + 0.06, -REC, -REC + 0.12, s0, end, "kbt") } else { self.q(w, "Frame", m - 0.12, m + 0.12, 0.08 - REC, s0, end) }
        if fine { for (p, q, k) in [(a, a + 0.07, "kbtl"), (b - 0.07, b, "kbtr")] { self.bx(w, "Frame", p, q, -REC, -REC + 0.09, s0, end, k) } }
        for f in f0..f1 {
            let (s, t) = (if f == f0 { s0 } else { zf(f) + SILL }, zf(f) + HEAD);
            let stone = (quiet || f == f0) && !(door && f == f0);
            if f > f0 {
                if quiet { let e = cl(y1, t - FL, s); self.q(w, "Stone", a, b, 0.0, t - FL, e); self.q(w, "Wall", a, b, 0.0, e, s) } else if l == 0 { self.bx(w, "Panel", a, b, -REC, -0.07, t - FL, s, "klr") } else { self.q(w, "Panel", a, b, -0.07, t - FL, s); self.lid(w, "Panel", a, b, -REC, -0.07, s) }
            }
            if !fine {
                if stone { self.m.quad("Trim", w.at(a, 0.06, s - 0.1), w.at(b, 0.06, s - 0.1), w.at(b, 0.05 - REC, s), w.at(a, 0.05 - REC, s)) }
                if self.busy < 2 { self.q(w, "Frame", a, b, 0.06 - REC, s - 0.05, s + 0.2) }
                else if l == 0 && self.busy < 3 { for (z0, z1) in [(s, s + 0.09), ((s + t) / 2.0 - 0.035, (s + t) / 2.0 + 0.035), (t - 0.08, t)] { self.q(w, "Frame", a, b, 0.09 - REC, z0, z1) } }
                continue;
            }
            if f == f0 || quiet { self.lid(w, "Trim", a, b, -REC, 0.0, s) }
            if f + 1 == f1 || quiet { self.m.quad(if t < y1 { "Stone" } else { "Wall" }, w.at(a, -REC, t), w.at(b, -REC, t), w.at(b, 0.0, t), w.at(a, 0.0, t)) }
            if stone { self.bx(w, "Trim", a - 0.06, b + 0.06, 0.0, 0.08, s - 0.12, s, "k") }
            for (z0, z1, k) in [(t - 0.08, t, "klrt"), (s, s + 0.09, "klrb"), ((s + t) / 2.0 - 0.035, (s + t) / 2.0 + 0.035, "klr")] { self.bx(w, "Frame", a, b, -REC, -REC + 0.09, z0, z1, k) }
            if f + 1 == f1 && !quiet { self.bx(w, "Trim", a - 0.08, b + 0.08, 0.0, 0.07, t, t + 0.2, "k") }
            // boards on the panel
            if f > f0 && !quiet { self.m.close_up(|me| for i in 1..6 { let u = a + (b - a) * i as f64 / 6.0; me.quad("Frame", w.at(u - 0.012, -0.06, t - FL), w.at(u + 0.012, -0.06, t - FL), w.at(u + 0.012, -0.06, s), w.at(u - 0.012, -0.06, s)) }) }
        }
    }
    /// A glazed bay that stands out of the wall from the first floor up to the roof line: posts at its corners in one piece,
    /// three lights in front and one at each side, a panel at every floor.
    fn bay(&mut self, w: &Wall, a: f64, b: f64, hi: i32, top: f64) {
        let (z0, z1, l) = (GH - 0.04, zf(hi) - 0.4, self.m.l);
        if hi < 2 { return }
        // the panel under the windows of floor f
        let panel = |f: i32| (if f == 1 { z0 } else { zf(f) - FL + HEAD - 0.05 }, zf(f) + 0.55);
        // its two sides as walls of their own
        let (p, q) = (w.at(a, 0.0, 0.0), w.at(b, OUT, 0.0));
        let side = [Wall { a: [p[0], p[1]], d: w.o, o: [-w.d[0], -w.d[1]] }, Wall { a: [q[0], q[1]], d: [-w.o[0], -w.o[1]], o: w.d }];
        if l == 2 {
            self.skin(w, "PanelF", a, b, 0.0, OUT, z0, z1, "flrt");
            self.gl(w, "Glass", a + 0.22, b - 0.22, OUT + 0.05, panel(1).1 + 0.05, z1 - 0.25, top);
            for f in 2..hi { let (p, q) = panel(f); self.q(w, "PanelF", a, b, OUT + 0.1, p - 0.05, q + 0.05) }
            return;
        }
        const E: f64 = 0.15;
        let e = if l == 0 { E } else { 0.0 }; // (flat posts leave a gap beside them)
        self.gl(w, "Glass", a + e, b - e, OUT - 0.1, z0, z1, top);
        for s in &side { self.gl(s, "Glass", 0.0, OUT, -0.06, z0, z1, top) }
        let n = rnd((b - a) / 1.05).max(2);
        if l == 0 {
            for (p, q) in [(a, a + E), (b - E, b)] { self.bx(w, "Panel", p, q, OUT - E, OUT, z0, z1, "bt") }
            for s in &side { let (p, q) = if s.o == w.d { (OUT - 0.07, OUT) } else { (0.0, 0.07) }; self.bx(s, "Panel", p, q, -0.08, 0.0, z0, z1, "kbt") }
            for i in 1..n { let u = a + (b - a) * i as f64 / n as f64; self.bx(w, "Panel", u - 0.045, u + 0.045, OUT - 0.1, OUT - 0.02, z0, z1, "kbt") }
        } else {
            for (p, q) in [(a, a + E + 0.03), (b - E - 0.03, b)] { self.q(w, "Panel", p, q, OUT, z0, z1) }
            for s in &side { self.q(s, "Panel", if s.o == w.d { 0.0 } else { OUT - E }, if s.o == w.d { E } else { OUT }, 0.0, z0, z1) }
            for i in 1..n { let u = a + (b - a) * i as f64 / n as f64; self.q(w, "Panel", u - 0.07, u + 0.07, OUT - 0.04, z0, z1) }
        }
        for f in 1..hi {
            let (p, q) = panel(f);
            if l == 0 { self.bx(w, "Panel", a + E, b - E, OUT - 0.1, OUT - 0.03, p, q, "klrb") } else { self.q(w, "Panel", a + E, b - E, OUT - 0.03, p, q) }
            for s in &side { self.q(s, "Panel", 0.0, OUT, -0.02, p, q) }
            match (l, self.busy) { (0, 0 | 1) => self.bx(w, "Panel", a + E, b - E, OUT - 0.1, OUT - 0.04, q + 0.5, q + 0.56, "klr"), (0, 2) => self.q(w, "Panel", a + E, b - E, OUT - 0.04, q + 0.5, q + 0.56), _ => {} }
        }
        self.skin(w, "Panel", a, b, 0.0, OUT, z0, z0, "b");
        self.bx(w, "Trim", a - 0.06, b + 0.06, 0.0, OUT + 0.08, z1, z1 + 0.16, "k");
    }
    /// The top of a stretch of wall. The roof has a stone line, brick with a sunk panel over every bay, and a cornice; over
    /// a terrace there is a low parapet with a rail.
    fn cap(&mut self, r: usize, k0: usize, k1: usize) {
        let (w, di, u0, u1, hi, c) = { let q = &self.runs[r]; (q.w, q.di, q.us[k0], q.us[k1], q.hi[k0], [q.c[k0], q.c[k1 - 1]]) };
        // 1 at a corner or over a lower part, 0 where it goes on, -1 against a higher wall
        let over = |c: (i32, i32), s: i32| { let e = self.end(di, c, s, hi - 1); let d = DIRS[di].0; let h = self.hh(c.0 + d[0] * s, c.1 + d[1] * s); if e != 0 { e } else { (hi - h).signum() } };
        let (e0, e1) = (over(c[0], -1), over(c[1], 1));
        // south and north run round the corners, east and west lie between them
        let ends = |g: f64| if di % 2 == 0 { (u0 - if e0 == 1 { g } else { 0.0 }, u1 + if e1 == 1 { g } else { 0.0 }) } else { (u0, u1) };
        let (main, z, l) = (hi == self.n, zf(hi), self.m.l);
        let (g, th) = if main { (if di < 2 { 0.46 } else { MB - 0.02 }, 0.28) } else { (0.05, 0.12) };
        let zt = z + if main { PAR } else { LOW };
        self.skin(&w, "Wall", u0, u1, -TH, 0.0, z, zt - 0.12, "k");
        let (p, q) = ends(if main { MB - 0.02 } else { g });
        match l { 0 => self.bx(&w, "Trim", p, q, -TH - 0.05, g, zt - th, zt, ""), _ => self.skin(&w, "Trim", p, q, -TH - 0.05, g, zt - th - if l == 2 { 0.05 } else { 0.0 }, zt, "ftlr") }
        if !main { if l == 0 { self.rail(&w, u0 + 0.15, u1 - 0.15, z) } return }
        let (p, q) = ends(0.1);
        let (y0, y1) = (z - 0.26, z - 0.02);
        match l { 0 => self.bx(&w, "Trim", p, q, 0.0, 0.1, y0, y1, "k"), _ => self.skin(&w, "Trim", p, q, 0.0, 0.1, y0 - 0.04, y1 + 0.04, "ft") }
        if l == 0 && di < 2 && self.busy < 2 { // blocks under the cornice
            let n = rnd((u1 - u0) / 0.95);
            for i in 0..n { let u = u0 + (u1 - u0) * (i as f64 + 0.5) / n as f64; self.bx(&w, "Trim", u - 0.1, u + 0.1, 0.0, g - 0.1, zt - th - 0.2, zt - th, "kt") }
        }
        for k in k0..k1 { // the three bays over the way in rise over the rest
            if k + 3 > k1 || self.runs[r].k[k..k + 3] != [K::Bay; 3] { continue }
            let (a, b, h) = (self.runs[r].us[k] + 0.2, self.runs[r].us[k + 3] - 0.2, zt + 0.95);
            self.bx(&w, if l == 2 { "WallF" } else { "Wall" }, a, b, -TH, 0.1, zt, h, "b");
            self.bx(&w, "Trim", a - 0.12, b + 0.12, -TH - 0.08, 0.24, h, h + 0.2, "");
        }
        for k in k0..k1 { let (a, b) = self.hole(r, k); if di < 2 { self.q(&w, if l == 2 { "PanelF" } else { "Panel" }, a, b, if l == 2 { 0.05 } else { 0.012 }, y1 + 0.14, zt - th - 0.28) } }
    }
    /// A thin rail on the parapet of a terrace.
    fn rail(&mut self, w: &Wall, a: f64, b: f64, z: f64) {
        self.bx(w, "Metal", a, b, -0.18, -0.12, z + 1.06, z + 1.12, ""); self.bx(w, "Metal", a, b, -0.17, -0.13, z + 0.83, z + 0.87, "lr");
        let n = rnd((b - a) / 1.9).max(1);
        for i in 0..=n { let u = a + 0.03 + (b - a - 0.06) * i as f64 / n as f64; self.bx(w, "Metal", u - 0.03, u + 0.03, -0.18, -0.12, z + LOW, z + 1.06, "bt") }
    }
    // ---------------------------------------------------------------- what stands on the terraces
    fn table(&mut self, w: &Wall, v: f64, o: f64, z: f64) {
        let was = std::mem::replace(&mut self.m.fine, true);
        self.bx(w, "Trim", v - 0.3, v + 0.3, o - 0.28, o + 0.28, z + 0.68, z + 0.73, ""); self.bx(w, "Metal", v - 0.04, v + 0.04, o - 0.04, o + 0.04, z, z + 0.68, "bt");
        for s in [-0.62, 0.62] { self.bx(w, "Wood", v + s - 0.21, v + s + 0.21, o - 0.21, o + 0.21, z + 0.4, z + 0.46, ""); let k = v + s * 1.32; self.bx(w, "Wood", k - 0.03, k + 0.03, o - 0.21, o + 0.21, z, z + 0.85, "") }
        self.m.fine = was;
    }
    fn flat(&mut self, mat: &str, a: f64, b: f64, c: f64, d: f64, z: f64) { if c - a > 0.02 && d - b > 0.02 { self.m.quad_uv(mat, [a, b, z], [c, b, z], [c, d, z], [a, d, z], [[a, b], [c, b], [c, d], [a, d]], [0.0; 2]) } }
    /// A shrub clipped round, in a stone tub.
    fn tub(&mut self, x: f64, y: f64, z: f64, r: f64, hh: f64) {
        if self.m.l == 2 { return }
        self.m.bx("Stone", x - r, y - r, z, x + r, y + r, z + 0.45, "b");
        let (n, k) = (self.m.pick(7, 5, 4), r * 0.92);
        let ring: Vec<Vec<V3>> = [[0.7, 0.0], [1.0, 0.38], [0.86, 0.74], [0.4, 1.0]].iter().enumerate().map(|(i, [f, q])| ngon(x, y, k * f, n, i as f64 * 0.5).iter().map(|p| at(*p, z + 0.42 + hh * q)).collect()).collect();
        for p in ring.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad("Green", p[0][i], p[0][j], p[1][j], p[1][i]) } }
        self.m.poly("Green", &ring[3]);
    }
    /// A clipped hedge along x or y, a little uneven along its top close up.
    fn hedge(&mut self, a: f64, b: f64, c: f64, d: f64, z: f64, hh: f64) {
        if self.m.l > 0 { self.m.bx(if self.m.l == 1 { "Hedge" } else { "GreenF" }, a, b, z, c, d, z + hh, "b"); return }
        let (along, l) = (c - a > d - b, (c - a).max(d - b));
        let n = rnd(l / [1.4, 2.4, 5.0, 12.0][self.busy as usize]).max(1);
        for i in 0..n {
            let (s, e) = (l * i as f64 / n as f64, l * (i + 1) as f64 / n as f64);
            let [x0, y0, x1, y1] = if along { [a + s, b, a + e, d] } else { [a, b + s, c, b + e] };
            let mut t = Dice::at([x0, y0, z]);
            let (h, g) = (z + hh * t.u(0.95, 1.04), if along { [0.0, 0.07] } else { [0.07, 0.0] });
            let top = rect(x0 + g[0], y0 + g[1], x1 - g[0], y1 - g[1]);
            self.m.loft("Hedge", &rect(x0, y0, x1, y1), &top, z, h);
            self.m.poly("Hedge", &top.iter().map(|p| at(*p, h)).collect::<Vec<_>>());
        }
    }
    // ---------------------------------------------------------------- the roofs
    /// What lies along one side of a flat piece at level lv: 0 an edge, 1 a higher wall, 2 more of the same.
    fn beside(&self, q: Rect4, di: usize, lv: i32) -> i32 {
        let v: Vec<i32> = match di { 0 => (q.0..q.1).map(|i| self.hh(i, q.2 - 1)).collect(), 1 => (q.2..q.3).map(|j| self.hh(q.1, j)).collect(), 2 => (q.0..q.1).map(|i| self.hh(i, q.3)).collect(), _ => (q.2..q.3).map(|j| self.hh(q.0 - 1, j)).collect() };
        if v.iter().any(|h| *h < lv) { 0 } else if v.iter().any(|h| *h > lv) { 1 } else { 2 }
    }
    fn roofs(&mut self) {
        for lv in 1..=self.n {
            for (k, q) in self.rects(lv).into_iter().enumerate() {
                let [mut a, mut b, mut c, mut d] = [self.xs[q.0 as usize], self.ys[q.2 as usize], self.xs[q.1 as usize], self.ys[q.3 as usize]];
                let (z, s) = (zf(lv), [0, 1, 2, 3].map(|di| self.beside(q, di, lv)));
                self.flat(if lv == self.n { "Roof" } else { "Deck" }, a, b, c, d, z);
                if s[0] == 0 { b += TH } if s[1] == 0 { c -= TH } if s[2] == 0 { d -= TH } if s[3] == 0 { a += TH }
                if lv < self.n { self.terrace([a, b, c, d], z, s) } else if k == 0 { self.top([a, b, c, d], z) }
            }
        }
    }
    /// A terrace belongs to the flats behind it: a hedge in a trough along its edge, a low wall between two flats, here
    /// and there a table.
    fn terrace(&mut self, [a, b, c, d]: [f64; 4], z: f64, s: [i32; 4]) {
        let (w, l) = (c - a, d - b);
        if w < 1.0 || l < 1.0 { return }
        let g = 0.5;
        for di in 0..4 {
            if s[di] != 0 || (if di % 2 == 0 { l } else { w }) < 2.0 { continue }
            let (p, q) = if di % 2 == 0 { (a, c) } else { (b, d) };
            let (p, q) = (p + if di % 2 == 1 && s[0] == 0 { 1.5 } else { 0.4 }, q - if di % 2 == 1 && s[2] == 0 { 1.5 } else { 0.4 });
            let n = rnd((q - p) / 7.6).max(1);
            for i in 0..n {
                let (u, v) = (p + (q - p) * i as f64 / n as f64 + if i > 0 { 0.7 } else { 0.0 }, p + (q - p) * (i + 1) as f64 / n as f64 - if i + 1 < n { 0.7 } else { 0.0 });
                if v - u < 0.8 { continue }
                let [x0, y0, x1, y1] = match di { 0 => [u, b, v, b + g], 1 => [c - g, u, c, v], 2 => [u, d - g, v, d], _ => [a, u, a + g, v] };
                if self.m.l == 2 { self.m.bx("GreenF", x0, y0, z, x1, y1, z + 0.92, "b"); continue }
                self.m.bx("Stone", x0, y0, z, x1, y1, z + 0.4, "b"); self.hedge(x0 + 0.05, y0 + 0.05, x1 - 0.05, y1 - 0.05, z + 0.38, 0.5);
            }
        }
        if self.m.l == 2 { return }
        // which way its flats lie side by side
        let long = if s[2] == 1 || s[0] == 1 { true } else if s[1] == 1 || s[3] == 1 { false } else { return };
        let (p, q) = if long { (a, c) } else { (b, d) };
        let n = rnd((q - p) / 7.6).max(1);
        // (seen from outside a wall runs to the right, or what stands on it is inside out)
        let (at, along, off) = if s[2] == 1 { ([a, d], [1.0, 0.0], [0.0, -1.0]) } else if s[0] == 1 { ([c, b], [-1.0, 0.0], [0.0, 1.0]) } else if s[3] == 1 { ([a, b], [0.0, 1.0], [1.0, 0.0]) } else { ([c, d], [0.0, -1.0], [-1.0, 0.0]) };
        let wall = Wall { a: at, d: along, o: off };
        let deep = if long { l } else { w };
        for i in 0..n {
            let u = (q - p) * i as f64 / n as f64;
            let v = u + (q - p) / n as f64;
            if i > 0 { let (x, y) = (wall.at(u, 0.0, z), wall.at(u, (deep - 0.8).min(2.2), z)); let [x0, x1, y0, y1] = [x[0].min(y[0]), x[0].max(y[0]), x[1].min(y[1]), x[1].max(y[1])]; let e = if long { [0.07, 0.0] } else { [0.0, 0.07] }; self.m.bx("Wall", x0 - e[0], y0 - e[1], z, x1 + e[0], y1 + e[1], z + 1.5, "b") }
            let mut t = Dice::at(wall.at(u, 1.0, z));
            if self.m.l > 0 || self.busy > 1 || deep < 2.2 || t.f() > 0.55 || v - u < 3.4 { continue }
            self.table(&wall, t.u(u + 1.3, v - 1.3), cl(deep * 0.4, 0.8, 1.4), z)
        }
    }
    /// The roof: at the back a low house under panels that face the sun; all before it is left for the game's rooftops.
    fn top(&mut self, [a, b, c, d]: [f64; 4], z: f64) {
        let (w, l) = (c - a, d - b);
        let mut y = d;
        if w > 5.8 && l > 8.0 {
            let (h, deep, x) = (cl(w * 0.22, 1.5, 8.0), cl(l * 0.2, 2.6, 4.6), (a + c) / 2.0);
            y = d - 0.6 - deep;
            self.sunhouse([x - h, y, x + h, d - 0.6], z);
            y -= 0.9;
        }
        if y - b > 1.2 { self.info.trays.push(Tray { x0: a, y0: b, x1: c, y1: y, z }) } else { self.info.eaves = z }
    }
    /// Brick at the back and the sides, glass doors to the south, and one roof that rises to the back, full of sun panels.
    fn sunhouse(&mut self, [x0, y0, x1, y1]: [f64; 4], z: f64) {
        let (l, deep, h0, h1) = (x1 - x0, y1 - y0, 2.45, 3.5);
        let near = self.m.near();
        for (x, right) in [(x0, false), (x1, true)] {
            let mut p = vec![[x, y1, z], [x, y0, z], [x, y0, z + h0], [x, y1, z + h1]];
            if right { p.reverse() }
            let uv: Vec<V2> = p.iter().map(|q| [q[1], q[2]]).collect();
            self.m.poly_uv("Wall", &p, &uv, [0.0; 2]);
        }
        let (s, k) = (Wall { a: [x0, y0], d: [1.0, 0.0], o: [0.0, -1.0] }, Wall { a: [x1, y1], d: [-1.0, 0.0], o: [0.0, 1.0] });
        self.q(&k, "Wall", 0.0, l, 0.0, z, z + h1);
        self.q(&s, "Wall", 0.0, l, 0.0, z, z + h0);
        let (a, b) = (0.4, l - 0.4);
        self.gl(&s, "Glass", a, b, 0.05, z + 0.12, z + h0 - 0.25, z + h0);
        if near {
            let n = rnd((b - a) / 1.2).max(2);
            for i in 0..=n { let u = a + (b - a) * i as f64 / n as f64; self.bx(&s, "Panel", u - 0.05, u + 0.05, 0.0, 0.12, z, z + h0 - 0.2, "kbt") }
            self.bx(&s, "Panel", a, b, 0.0, 0.12, z + h0 - 0.3, z + h0 - 0.2, "k");
        }
        // the roof, a hand thick, and the panels on it
        let (g, t) = (0.45, 0.16);
        let at_y = |y: f64, up: f64| z + h0 + (h1 - h0) * (y - y0) / deep + up;
        let sheet = |m: &mut Mesh, mat: &str, a: f64, b: f64, c: f64, d: f64, up: f64| m.quad_uv(mat, [a, b, at_y(b, up)], [c, b, at_y(b, up)], [c, d, at_y(d, up)], [a, d, at_y(d, up)], [[a, b], [c, b], [c, d], [a, d]], [0.0; 2]);
        let (p0, q0, p1, q1) = (x0 - g, y0 - 0.9, x1 + g, y1 + 0.15);
        sheet(self.m, "Frame", p0, q0, p1, q1, t);
        if self.m.l < 2 { self.m.quad("Frame", [p0, q1, at_y(q1, 0.0)], [p1, q1, at_y(q1, 0.0)], [p1, q0, at_y(q0, 0.0)], [p0, q0, at_y(q0, 0.0)]) }
        self.m.quad("Frame", [p0, q0, at_y(q0, 0.0)], [p1, q0, at_y(q0, 0.0)], [p1, q0, at_y(q0, t)], [p0, q0, at_y(q0, t)]);
        self.m.quad("Frame", [p1, q1, at_y(q1, 0.0)], [p0, q1, at_y(q1, 0.0)], [p0, q1, at_y(q1, t)], [p1, q1, at_y(q1, t)]);
        self.m.quad("Frame", [p0, q1, at_y(q1, 0.0)], [p0, q0, at_y(q0, 0.0)], [p0, q0, at_y(q0, t)], [p0, q1, at_y(q1, t)]);
        self.m.quad("Frame", [p1, q0, at_y(q0, 0.0)], [p1, q1, at_y(q1, 0.0)], [p1, q1, at_y(q1, t)], [p1, q0, at_y(q0, t)]);
        let (m, rows) = (if self.m.l == 2 { 1 } else { rnd(l / 1.9).max(2) }, if self.m.l == 2 { 1 } else { 3 });
        let e = if self.m.l == 2 { 0.0 } else { 0.05 };
        for i in 0..m { for j in 0..rows {
            let f = |k: i32, n: i32, a: f64, b: f64| a + (b - a) * k as f64 / n as f64;
            sheet(self.m, if self.m.l == 2 { "SolarF" } else { "Solar" }, f(i, m, p0 + 0.25, p1 - 0.25) + e, f(j, rows, q0 + 0.25, q1 - 0.3) + e, f(i + 1, m, p0 + 0.25, p1 - 0.25) - e, f(j + 1, rows, q0 + 0.25, q1 - 0.3) - e, t + 0.05)
        } }
    }
    // ---------------------------------------------------------------- the ground
    fn ground(&mut self) {
        let (hw, hd) = (self.w / 2.0, self.d / 2.0);
        self.m.bx("Pave", -hw, -hd, 0.0, hw, hd, PV, "b");
        let market = self.gr == 2;
        for r in 0..self.runs.len() {
            let (w, di, us) = { let q = &self.runs[r]; if q.lo > 0 { continue } (q.w, q.di, q.us.clone()) };
            let n = us.len() - 1;
            if di > 1 { for k in 0..n { self.plain(&w, us[k], us[k + 1], di == 2 && k + 1 == n) } continue }
            // the way in to the homes: in the middle of the front, or at the west end beside the market
            let lobby = if di > 0 { n } else if market { 0 } else { (n - 1) / 2 };
            let mut k = 0;
            while k < n {
                if k == lobby { self.lobby(&w, us[k], us[k + 1]); k += 1; continue }
                let end = if k < lobby { lobby } else { n };
                // the market's windows are two bays wide; an odd bay comes first
                let e = if market { k + 2 - (end - k) % 2 } else { k + 1 };
                let (u0, u1, no) = (us[k], us[e], k + di * (di + n) / 2);
                if self.gr == 3 { self.home(&w, u0, u1, (k + (k > lobby) as usize) % 2 == 0) }
                else { self.shop(&w, [u0, u0 + if market && di == 1 && k == 0 { CH } else { 0.0 }, u1 - if market && di == 0 && e == n { CH } else { 0.0 }, u1], no, k == 0, e == n) }
                k = e;
            }
        }
        if market { self.corner() }
    }
    /// The stone round an opening from `a` to `b`, s to t, at the ground floor. From afar it is one piece, and what belongs
    /// in the opening lies flat on it.
    #[allow(clippy::too_many_arguments)]
    fn round(&mut self, w: &Wall, u0: f64, u1: f64, a: f64, b: f64, s: f64, t: f64) {
        if self.m.l == 2 { self.q(w, "Stone", u0, u1, 0.0, PV, GH - 0.2); return }
        self.q(w, "Stone", u0, u1, 0.0, t, GH - 0.2);
        self.q(w, "Stone", u0, a, 0.0, PV, t); self.q(w, "Stone", b, u1, 0.0, PV, t); self.q(w, "Stone", a, b, 0.0, PV, s);
    }
    /// The granite at the foot of a wall.
    fn foot(&mut self, w: &Wall, p: f64, q: f64) { if self.m.l == 2 { self.q(w, "Base", p, q, 0.05, PV, 0.7) } else { self.bx(w, "Base", p, q, 0.0, 0.06, PV, 0.7, "kb") } }
    /// One window of the ground floor, two sashes wide.
    fn pane(&mut self, w: &Wall, a: f64, b: f64, s: f64, t: f64) {
        if self.m.l == 2 { self.gl(w, "Glass", a + 0.08, b - 0.08, 0.05, s + 0.1, t - 0.2, 4.0); return }
        self.jamb(w, "Stone", a, b, 0.0, REC, s, t, "Trim");
        self.gl(w, "Glass", a, b, -REC, s, t, 4.0);
        let m = (a + b) / 2.0;
        if !self.m.near() { self.q(w, "Frame", m - 0.1, m + 0.1, 0.08 - REC, s, t); return }
        for (p, q) in [(a, a + 0.07), (m - 0.05, m + 0.05), (b - 0.07, b)] { self.bx(w, "Frame", p, q, -REC, -REC + 0.1, s, t, "kbt") }
        for z in [s, (s + t) / 2.0 - 0.035, t - 0.07] { self.bx(w, "Frame", a, b, -REC, -REC + 0.08, z, z + 0.07, "klr") }
        self.bx(w, "Trim", a - 0.06, b + 0.06, 0.0, 0.09, s - 0.12, s, "k");
    }
    /// A quiet bay: a window high up in the stone; one bay at the back has the service door.
    fn plain(&mut self, w: &Wall, u0: f64, u1: f64, service: bool) {
        let (m, h) = ((u0 + u1) / 2.0, cl((u1 - u0) * 0.22, 0.42, 0.85));
        if service && u1 - u0 > 2.1 {
            self.foot(w, u0, m - 0.8); self.foot(w, m + 0.8, u1);
            self.round(w, u0, u1, m, m, PV, 2.6);
            self.door(w, m, 0.02, PV, 1.3, 2.3, "Sign", 1); self.bx(w, "Trim", m - 1.0, m + 1.0, 0.0, 0.3, 2.75, 2.88, "k");
            if self.m.near() { self.lamp(w, m + 1.05, 2.1) }
            return;
        }
        self.foot(w, u0, u1);
        self.round(w, u0, u1, m - h, m + h, 1.6, 3.2);
        self.pane(w, m - h, m + h, 1.6, 3.2)
    }
    #[allow(clippy::too_many_arguments)]
    fn door(&mut self, w: &Wall, u: f64, o: f64, z: f64, wd: f64, hh: f64, mat: &str, leaves: i32) {
        let h = wd / 2.0;
        if !self.m.near() { self.q(w, mat, u - h, u + h, o + 0.06, z, z + hh); self.gl(w, "Glass", u - h + 0.2, u + h - 0.2, o + 0.12, z + 0.8, z + hh - 0.2, 4.0); return }
        for (p, q) in [(u - h - 0.1, u - h), (u + h, u + h + 0.1)] { self.bx(w, "Metal", p, q, o - 0.05, o + 0.14, z, z + hh + 0.1, "kb") }
        self.bx(w, "Metal", u - h, u + h, o - 0.05, o + 0.14, z + hh, z + hh + 0.1, "klr");
        for k in 0..leaves {
            let a = u - h + wd * k as f64 / leaves as f64 + 0.02;
            let b = a + wd / leaves as f64 - 0.04;
            self.bx(w, mat, a, b, o - 0.05, o + 0.05, z, z + 0.45, "kb"); self.bx(w, mat, a, b, o - 0.05, o + 0.05, z + hh - 0.14, z + hh, "kt");
            for q in [a, b - 0.14] { self.bx(w, mat, q, q + 0.14, o - 0.05, o + 0.05, z + 0.45, z + hh - 0.14, "kbt") }
            self.gl(w, "Glass", a + 0.14, b - 0.14, o, z + 0.45, z + hh - 0.14, 4.0);
            let (p, q) = if k == 0 { (b - 0.1, b - 0.05) } else { (a + 0.05, a + 0.1) };
            self.bx(w, "Brass", p, q, o + 0.05, o + 0.11, z + 0.9, z + 1.4, "k");
        }
    }
    fn lamp(&mut self, w: &Wall, u: f64, z: f64) { self.bx(w, "Metal", u - 0.05, u + 0.05, 0.0, 0.16, z + 0.28, z + 0.34, ""); self.bx(w, "Glow", u - 0.09, u + 0.09, 0.08, 0.26, z - 0.08, z + 0.28, "") }
    fn way_in(&mut self, w: &Wall, u: f64, o: f64, rank: u8) { let p = w.at(u, o, 0.0); self.ways.push((rank, [p[0], p[1]])) }
    /// The way in to the homes: a portal of dark panels round a lit hall, a flat canopy, a clipped shrub at either side.
    fn lobby(&mut self, w: &Wall, u0: f64, u1: f64) {
        let (m, t, dp) = ((u0 + u1) / 2.0, 3.35, 1.0);
        let h = cl((u1 - u0) / 2.0 - 0.45, 0.85, 1.6);
        let (a, b) = (m - h, m + h);
        let dw = 1.8f64.min(b - a - 0.2);
        self.way_in(w, m, 0.0, 0);
        self.round(w, u0, u1, a, b, PV, t);
        self.foot(w, u0, a - 0.2); self.foot(w, b + 0.2, u1);
        if self.m.l == 2 { self.q(w, "PanelF", a - 0.2, b + 0.2, 0.06, PV, t + 0.26); self.gl(w, "Glass", a + 0.1, b - 0.1, 0.12, PV + 0.4, t - 0.2, 4.0); self.skin(w, "Metal", a - 0.2, b + 0.2, 0.0, 1.5, 2.62, 2.74, "ft"); return }
        self.jamb(w, "Panel", a, b, 0.0, dp, PV, t, "Path");
        self.q(w, "Lit", a, b, -dp, PV, t);
        self.door(w, m, -0.3, PV, dw, 2.35, "Door", 2);
        for (p, q) in [(a - 0.2, a), (b, b + 0.2)] { self.bx(w, "Panel", p, q, 0.0, 0.2, PV, t, "kb") }
        self.bx(w, "Panel", a - 0.2, b + 0.2, 0.0, 0.2, t, t + 0.26, "k");
        self.bx(w, "Metal", a - 0.2, b + 0.2, 0.0, 1.5, 2.62, 2.74, "k");
        if !self.m.near() { return }
        self.gl(w, "Glass", a, b, -0.32, PV + 2.45, t, 4.0);
        for (p, q) in [(a, m - dw / 2.0 - 0.1), (m + dw / 2.0 + 0.1, b)] { if q - p > 0.15 { self.gl(w, "Glass", p, q, -0.32, PV, PV + 2.45, 4.0); self.bx(w, "Metal", p, q, -0.36, -0.26, PV + 2.35, PV + 2.45, "k") } }
        for s in [-1.0, 1.0] { self.lamp(w, m + s * (h + 0.42), 2.15); if (u1 - u0) / 2.0 > 1.8 { let p = w.at(m + s * 1.72, 0.45, 0.0); self.tub(p[0], p[1], PV, 0.27, 0.85) } }
    }
    /// A shop: a lit window with goods in it, a door in a dark colour, an awning, and over it the board for its name. The
    /// market's has a stand of fruit before it. `u`: the front, and inside it what a cut corner leaves for glass.
    fn shop(&mut self, w: &Wall, u: [f64; 4], no: usize, c0: bool, c1: bool) {
        let [u0, a0, b0, u1] = u;
        let (big, t, o) = (self.gr == 2, 2.95, -0.3);
        let (a, b) = (a0 + if a0 > u0 { 0.12 } else if c0 { 0.5 } else { 0.24 }, b0 - if b0 < u1 { 0.12 } else if c1 { 0.5 } else { 0.24 });
        self.q(w, "Stone", u0, u1, 0.0, t, GH - 0.2);
        if self.m.l == 2 { self.q(w, "Stone", a0, b0, 0.0, PV, t) } else { for (p, q) in [(a0, a), (b, b0)] { self.q(w, "Stone", p, q, 0.0, PV, t); self.foot(w, p, q) } }
        let (left, dw) = (no % 2 == 0, 1.15f64.min((b - a) * 0.5));
        let m = if left { a + 0.1 + dw / 2.0 } else { b - 0.1 - dw / 2.0 };
        let (ga, gb) = if left { (m + dw / 2.0 + 0.12, b) } else { (a, m - dw / 2.0 - 0.12) };
        let (da, db) = if left { (a, ga) } else { (gb, b) };
        self.way_in(w, m, 0.0, 2 + no as u8);
        if self.m.l == 2 { self.gl(w, "Shop", a, b, 0.05, 0.4, t, 4.0) } else {
            self.jamb(w, "Panel", da, db, 0.0, 0.8, PV, t, "Path");
            self.gl(w, "Shop", da, db, -0.8, PV, t, 4.0);
            self.door(w, m, -0.72, PV, dw, 2.25, if no % 3 == 1 { "Sign" } else { "Door" }, 1);
            self.bx(w, "Sign", ga, gb, o - 0.1, 0.02, PV, 0.55, "kblr");
            self.jamb(w, "Lit", ga, gb, 0.0, 1.0, 0.55, t, "Wood"); self.q(w, "Lit", ga, gb, -1.0, 0.55, t);
            if self.m.near() {
                let n = rnd((gb - ga) / 1.5).max(1);
                for i in 0..=n { let u = cl(ga + (gb - ga) * i as f64 / n as f64, ga + 0.04, gb - 0.04); self.bx(w, "Metal", u - 0.04, u + 0.04, -0.12, 0.0, 0.55, t, "kbt") }
                self.bx(w, "Metal", ga, gb, -0.12, 0.0, 2.34, 2.42, "klr");
                let wd = (gb - ga) / n as f64;
                if self.busy < 3 { for i in 0..n { self.goods(w, ga + wd * (i as f64 + 0.5), -0.45, 0.55, no + i as usize, wd) } }
                if big && gb - ga > 3.0 && no % 4 < [4, 2, 1, 1][self.busy as usize] { self.fruit(w, (ga + gb) / 2.0, no) }
            }
        }
        let (p, q) = (u0 + if c0 { 0.3 } else { 0.18 }, u1 - if c1 { 0.3 } else { 0.18 });
        self.awning(w, p, q, 3.1, big);
        // the blank board: the game writes the tenant's name on it
        let (z0, z1, out) = (3.18, 3.7, if self.m.l == 2 { 0.08 } else { 0.1 });
        if self.m.l == 2 { self.q(w, "Sign", p, q, out, z0, z1) } else { self.bx(w, "Sign", p, q, 0.0, out, z0, z1, "k") }
        if q - p < 1.6 { return }
        let c = w.at((p + q) / 2.0, out, 0.0);
        self.info.boards.push(Board { x: c[0], y: c[1], z: (z0 + z1) / 2.0, face: w.o[1].atan2(w.o[0]), w: q - p, h: z1 - z0 });
    }
    /// A sloped awning with a strip that hangs down in front: plain canvas, or stripes.
    fn awning(&mut self, w: &Wall, a: f64, b: f64, z: f64, stripes: bool) {
        let (to, lo, l) = (1.2, z - 0.75, self.m.l);
        let n = if stripes && l < 2 { rnd((b - a) / 0.62).max(1) / 2 * 2 + 1 } else { 1 };
        for i in 0..n {
            let (p, q) = (a + (b - a) * i as f64 / n as f64, a + (b - a) * (i + 1) as f64 / n as f64);
            let mat = if i % 2 == 1 { "Trim" } else if stripes && l == 2 { "CanF" } else { "Can" };
            self.m.quad(mat, w.at(p, to, lo), w.at(q, to, lo), w.at(q, 0.02, z), w.at(p, 0.02, z));
            self.q(w, mat, p, q, to, lo - 0.22, lo);
        }
        if l == 2 { return }
        for (u, right) in [(a, false), (b, true)] { let mut p = [w.at(u, to, lo), w.at(u, 0.02, lo), w.at(u, 0.02, z)]; if !right { p.reverse() } self.m.poly("Can", &p); if l == 0 { p.reverse(); self.m.poly("Can", &p) } }
        if l == 0 { self.m.quad("Can", w.at(b, to, lo - 0.03), w.at(a, to, lo - 0.03), w.at(a, 0.02, z - 0.03), w.at(b, 0.02, z - 0.03)); self.q(w, "Can", b, a, to - 0.01, lo - 0.22, lo) }
    }
    /// What stands in a shop window: figures in clothes, shelves of goods, a table with a lamp.
    fn goods(&mut self, w: &Wall, u: f64, o: f64, z: f64, t: usize, wd: f64) {
        let it = |k: usize| ["Door", "Cloth", "Can", "Wood"][k % 4];
        match t % 3 {
            0 => for (q, c) in [(-0.24, it(t)), (0.24, it(t + 1))] {
                let v = u + q;
                self.bx(w, c, v - 0.15, v + 0.15, o - 0.18, o, z + 0.12, z + 1.2, "kb"); self.bx(w, "Wood", v - 0.08, v + 0.08, o - 0.17, o - 0.02, z + 1.24, z + 1.46, "kb"); self.bx(w, "Metal", v - 0.12, v + 0.12, o - 0.22, o + 0.04, z, z + 0.12, "kb");
            },
            1 => for (i, y) in [0.0, 0.58, 1.16].into_iter().enumerate() {
                self.bx(w, "Wood", u - wd * 0.4, u + wd * 0.4, o - 0.35, o, z + y, z + y + 0.06, "k");
                for q in 0..3 { let (e, v) = (0.22 + 0.1 * ((t + q) % 3) as f64, u - wd * 0.32 + wd * 0.24 * q as f64); self.bx(w, it(t + q + i), v, v + 0.19, o - 0.3, o - 0.1, z + y + 0.06, z + y + 0.06 + e, "kb") }
            },
            _ => {
                self.bx(w, "Wood", u - wd * 0.36, u + wd * 0.36, o - 0.34, o, z + 0.5, z + 0.58, "k"); self.bx(w, "Metal", u - 0.06, u + 0.06, o - 0.22, o - 0.12, z, z + 0.5, "kbt");
                for (q, i) in [(-0.26, 1), (0.0, 0), (0.26, 2)] { self.bx(w, it(t + i), u + q - 0.1, u + q + 0.1, o - 0.26, o - 0.06, z + 0.58, z + 0.8 + if i == 0 { 0.15 } else { 0.0 }, "kb") }
                self.bx(w, "Glow", u - 0.2, u + 0.2, o - 0.3, o, z + 1.5, z + 1.68, "");
            }
        }
    }
    /// Crates of fruit on a stepped stand under the awning.
    fn fruit(&mut self, w: &Wall, u: f64, no: usize) {
        for (j, (o, z)) in [(0.1, 0.72), (0.42, 0.46)].into_iter().enumerate() {
            self.bx(w, "Sign", u - 1.25, u + 1.25, o, o + 0.32, PV, z, "kb");
            for i in 0..5 { let c = u - 1.0 + 0.5 * i as f64; self.bx(w, "Wood", c - 0.23, c + 0.23, o + 0.02, o + 0.3, z, z + 0.12, "b"); self.bx(w, ["Can", "Hedge", "Brass", "Door", "Green"][(i + 2 * j + no) % 5], c - 0.18, c + 0.18, o + 0.06, o + 0.26, z + 0.12, z + 0.18, "b") }
        }
    }
    /// One home at the street: a stoop with iron rails up to its door, a wide window, a hedge behind a railing.
    fn home(&mut self, w: &Wall, u0: f64, u1: f64, left: bool) {
        let (z, m) = (0.62, if left { u0 + 1.05 } else { u1 - 1.05 });
        let (da, db, dt) = (m - 0.6, m + 0.6, 3.25);
        let (a, b) = if left { (db + 0.45, u1 - 0.4) } else { (u0 + 0.4, da - 0.45) };
        self.way_in(w, m, 0.0, 2);
        let (s, t, wide) = (1.35, 3.25, b - a > 0.7); // its window
        if self.m.l == 2 {
            self.round(w, u0, u1, da, db, z, dt);
            self.q(w, "PanelF", da, db, 0.05, z, dt); self.skin(w, "Stone", m - 0.7, m + 0.7, 0.0, 0.6, PV, 0.45, "ft");
            if wide { self.pane(w, a, b, s, t); self.skin(w, "GreenF", a - 0.1, b + 0.1, 0.1, 0.62, PV, 0.85, "ft") }
            return;
        }
        self.q(w, "Stone", u0, u1, 0.0, dt, GH - 0.2); self.q(w, "Stone", da, db, 0.0, PV, z);
        for (p, q) in if wide { self.q(w, "Stone", a, b, 0.0, PV, s); if left { [(u0, da), (db, a), (b, u1)] } else { [(u0, a), (b, da), (db, u1)] } } else { [(u0, da), (db, u1), (u1, u1)] } { self.q(w, "Stone", p, q, 0.0, PV, dt) }
        self.jamb(w, "Trim", da, db, 0.0, 0.42, z, dt, "Path"); self.q(w, "Panel", da, db, -0.42, z, dt);
        self.door(w, m, -0.34, z, 1.0, 2.15, if Dice::at(w.at(u0, 0.0, 0.0)).f() < 0.6 { "Door" } else { "Sign" }, 1);
        self.gl(w, "Glass", da + 0.1, db - 0.1, -0.38, z + 2.3, dt - 0.08, 4.0);
        self.bx(w, "Trim", da - 0.22, db + 0.22, 0.0, 0.5, dt + 0.04, dt + 0.2, "k");
        for i in 0..3 { self.bx(w, "Stone", m - 0.7, m + 0.7, 0.0, 0.28 * (3 - i) as f64, PV + 0.18 * i as f64, PV + 0.18 * (i + 1) as f64, "kb") }
        if self.m.near() {
            for s in [-0.66, 0.66] {
                for (o, z) in [(0.05, z), (0.78, PV)] { self.bx(w, "Metal", m + s - 0.025, m + s + 0.025, o - 0.025, o + 0.025, z, z + 0.95, "b") }
                let p = |o: f64, z: f64| w.at(m + s, o, z);
                for e in [0.02, -0.02] { let e = [w.d[0] * e, w.d[1] * e]; let f = |q: V3| [q[0] + e[0], q[1] + e[1], q[2]]; let v = [f(p(0.05, z + 0.88)), f(p(0.78, PV + 0.88)), f(p(0.78, PV + 0.95)), f(p(0.05, z + 0.95))]; self.m.poly("Metal", &v); self.m.poly("Metal", &[v[3], v[2], v[1], v[0]]) }
            }
            self.lamp(w, m + if left { 0.82 } else { -0.82 }, 2.3)
        }
        if wide {
            self.pane(w, a, b, s, t);
            let (p, q) = (a - 0.1, b + 0.1);
            self.bx(w, "Stone", p, q, 0.12, 0.66, PV, PV + 0.2, "b");
            let (x, y) = (w.at(p + 0.04, 0.16, 0.0), w.at(q - 0.04, 0.58, 0.0));
            self.hedge(x[0].min(y[0]), x[1].min(y[1]), x[0].max(y[0]), x[1].max(y[1]), PV + 0.18, 0.6);
            if self.m.near() { self.railing(w, p, q, 0.63) }
        }
    }
    /// Iron bars, as before every old house of the town.
    fn railing(&mut self, w: &Wall, p: f64, q: f64, o: f64) {
        let (z, h) = (PV + 0.2, 0.95);
        self.bx(w, "Metal", p, q, o - 0.02, o + 0.02, z + h - 0.1, z + h - 0.05, ""); self.bx(w, "Metal", p, q, o - 0.02, o + 0.02, z + 0.08, z + 0.13, "");
        let n = rnd((q - p) / [0.16, 0.3, 0.6, 1.2][self.busy as usize]).max(1);
        let w = *w;
        self.m.close_up(|m| for i in 0..=n {
            let u = p + 0.02 + (q - p - 0.04) * i as f64 / n as f64;
            let (a, b, t) = (u - 0.016, u + 0.016, z + h);
            m.quad("Metal", w.at(a, o, z), w.at(b, o, z), w.at(b, o, t), w.at(a, o, t)); m.quad("Metal", w.at(b, o, z), w.at(a, o, z), w.at(a, o, t), w.at(b, o, t));
        });
    }
    /// The market's corner is cut: its main door stands there behind a column that carries the corner above.
    fn corner(&mut self) {
        let (x1, y0, t, s) = (self.w / 2.0 - MF, -self.d / 2.0 + MF, 2.95, 0.5f64.sqrt());
        let w = Wall { a: [x1 - CH, y0], d: [s, s], o: [s, -s] };
        let l = CH * 2f64.sqrt();
        self.gl(&w, "Shop", 0.0, l, 0.0, PV, t, 4.0);
        self.door(&w, l / 2.0, 0.06, PV, 1.6, 2.35, "Door", 2);
        self.way_in(&w, l / 2.0, 0.0, 1);
        if self.m.near() { for u in [0.05, l - 0.05] { self.bx(&w, "Metal", u - 0.05, u + 0.05, 0.0, 0.12, PV, t, "kbt") } self.bx(&w, "Metal", 0.0, l, 0.0, 0.12, 2.5, 2.58, "klr") }
        self.m.poly("Trim", &[[x1 - CH, y0, t], [x1, y0 + CH, t], [x1, y0, t]]); // the soffit
        self.m.bx("Stone", x1 - 0.42, y0, 0.7, x1, y0 + 0.42, t, "bt"); self.m.bx("Base", x1 - 0.48, y0 - 0.06, PV, x1 + 0.06, y0 + 0.48, 0.7, "b");
    }
}
