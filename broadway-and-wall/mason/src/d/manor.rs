//! POSTWAR APARTMENTS, after Manhattan House, New York, 1951: one solid slab of brick on a stone base, wide windows in
//! ribbons, even stacks of balconies, a thin slab for a cornice that runs all the way round, and on the roof one pavilion
//! under a low arch. Everything stands on one grid of bays; a cell of the grid is so many storeys high, and walls, corners
//! and roofs are read off that.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
const GH: f64 = 4.2; // the ground floor
const PV: f64 = 0.1; // the top of the paving
const PAR: f64 = 1.0; // the parapet of the roof
const LOW: f64 = 0.62; // and of a terrace, with a rail on it
const TH: f64 = 0.3; // their thickness
const REC: f64 = 0.26; // how deep glass sits
const SILL: f64 = 0.85;
const HEAD: f64 = 2.85;
const MS: f64 = 1.15; // from the lot line to the wall: south, east, the two others
const ME: f64 = 0.95;
const MB: f64 = 0.4;
const DEP: f64 = 1.35; // a balcony's depth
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
/// How far the cornice stands out of a wall: less at the two sides that may touch a neighbour.
fn out(di: usize) -> f64 { if di < 2 { 0.6 } else { MB - 0.02 } }
/// How many bays a side has. A long one has an odd number, so that one bay is its middle; a very long one is three such
/// sides in a row.
fn bays(l: f64) -> i32 {
    let odd = |l: f64| 2 * rnd((l / 3.9 - 1.0) / 2.0) + 1;
    match rnd(l / 3.9 - 0.06) { n if n < 9 => n.max(if l > 7.2 { 3 } else { 2 }), _ if l > 104.0 => 3 * odd(l / 3.0), _ => odd(l) }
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
/// What a bay of wall is: a wide window that runs on into the next, glass doors onto a balcony, one small window.
#[derive(Clone, Copy, PartialEq, Debug)]
enum K { Ribbon, Door, Single }
/// A straight stretch of wall: its bays in order, where each begins, from which floor to which it shows; which bays are the
/// middle of a long one.
struct Run { di: usize, w: Wall, c: Vec<(i32, i32)>, us: Vec<f64>, lo: i32, hi: Vec<i32>, k: Vec<K>, mid: Vec<usize> }
/// An opening at one floor: from, to, its sill, whether people walk out of it, the bay lines that cross it.
struct Op { a: f64, b: f64, s: f64, door: bool, at: Vec<f64> }

struct B<'a> {
    m: &'a mut Mesh, info: Info, ways: Vec<(u8, V2)>,
    w: f64, d: f64, n: i32, sh: u8, gr: u8,
    xs: Vec<f64>, ys: Vec<f64>, nx: i32, ny: i32, h: Vec<i32>,
    runs: Vec<Run>,
    /// how many floors are of stone, and from which floor on a plain slab has its top: no balconies, a stone line under it
    base: i32, attic: i32,
    /// 0 an ordinary building, up to 3 a whole block: the more there is of it, the less each window gets
    busy: u8,
    /// where people go in: run, its first bay, the one after its last
    entry: (usize, usize, usize),
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    m.soft.push("Green".into());
    let n = lot.floors.max(1) as i32;
    let mut b = B {
        m, info: Info::default(), ways: vec![], w: lot.w, d: lot.d, n, sh: lot.shape, gr: lot.ground,
        xs: vec![], ys: vec![], nx: 0, ny: 0, h: vec![], runs: vec![], base: if n >= 9 { 2 } else { 1 }, attic: if lot.shape == 1 && n >= 7 { n - 1 } else { n }, busy: 0, entry: (0, 0, 1),
    };
    b.mass();
    b.find_runs();
    b.choose();
    // how much wall there is; what stands along the foot of each stretch, doors or a terrace, counts for two floors more
    let all: i32 = b.runs.iter().map(|r| r.hi.iter().map(|h| h - r.lo + 2).sum::<i32>()).sum();
    b.busy = [500, 1100, 2700].iter().filter(|n| all > **n).count() as u8;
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
    fn raise(&mut self, q: Rect4, lv: i32) { for i in q.0..q.1 { for j in q.2..q.3 { let e = &mut self.h[(i * self.ny + j) as usize]; *e = (*e).max(lv) } } }
    /// One block, filled from end to end: plain; with its top floors a bay back all round; or with a stair of terraces
    /// over the street in its upper half.
    fn mass(&mut self) {
        let (lx, ly, n) = (self.w - MB - ME, self.d - MS - MB, self.n);
        let even = |from: f64, l: f64| { let k = bays(l); (0..=k).map(|i| from + l * i as f64 / k as f64).collect::<Vec<f64>>() };
        let (x, y) = (-self.w / 2.0 + MB, -self.d / 2.0 + MS);
        self.xs = even(x, lx);
        // (a building three bays deep sets its top back by less than a bay)
        self.ys = if self.sh == 2 && bays(ly) < 4 { let e = cl(ly * 0.18, 1.3, 2.1); vec![y, y + e, y + ly / 2.0, y + ly - e, y + ly] } else { even(y, ly) };
        (self.nx, self.ny) = (self.xs.len() as i32 - 1, self.ys.len() as i32 - 1);
        self.h = vec![0; (self.nx * self.ny) as usize];
        let mut q = (0, self.nx, 0, self.ny);
        match self.sh {
            1 => self.raise(q, n),
            2 => {
                let steps: &[i32] = match n { ..=5 => &[1], 6..=11 => &[2], 12..=17 => &[3], 18..=26 => &[3, 2], _ => &[4, 3] };
                let mut lv = n - steps.iter().sum::<i32>();
                self.raise(q, lv);
                for s in steps {
                    let (sx, sy) = ((q.1 - q.0 > 3) as i32, (q.3 - q.2 > 3) as i32);
                    if sx + sy == 0 { break }
                    q = (q.0 + sx, q.1 - sx, q.2 + sy, q.3 - sy);
                    lv += s;
                    self.raise(q, lv);
                }
                self.raise(q, n);
            }
            _ => {
                // every step is as high as the next, four floors at most, and all together less than half the building
                let r = n * 9 / 20;
                let s = (if n < 8 { r } else { (r + 1) / 2 }).min(self.ny - 2).clamp(1, 4);
                let high = if r < 4 { 1 } else { rnd(r as f64 / s as f64).min(4) };
                let s = s.min(r / high);
                for k in 0..=s { self.raise((0, self.nx, k, self.ny), n - high * (s - k)) }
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
                    self.runs.push(Run { di, w: Wall { a, d: [d[0] as f64, d[1] as f64], o: [o[0] as f64, o[1] as f64] }, k: vec![K::Ribbon; c.len()], c, us, lo, hi, mid: vec![] });
                }
            }
        }
    }
    /// Which bay is what. Every third one from both ends towards the middle has the balconies, so a front is the same from
    /// left and right. The two quiet sides have small windows there.
    fn choose(&mut self) {
        for q in &mut self.runs {
            let top = *q.hi.iter().max().unwrap();
            let from = q.hi.iter().position(|h| *h == top).unwrap();
            let n = q.hi.iter().filter(|h| **h == top).count();
            let part = if n >= 27 && n % 6 == 3 { n / 3 } else { n };
            for k in 0..q.k.len() {
                let narrow = q.us[k + 1] - q.us[k] < 2.2;
                let i = if k < from || k >= from + n { 0 } else { (k - from) % part };
                let plain = narrow || q.lo > 0 || q.hi[k] < top || part < 3;
                if !plain && part >= 9 && 2 * i + 1 == part { q.mid.push(k) }
                q.k[k] = if narrow { K::Single } else if plain || i.min(part - 1 - i) % 3 != 1 { K::Ribbon } else if q.di < 2 { K::Door } else { K::Single };
            }
        }
    }
    /// The same at floor f: the stone base and the top have no balconies.
    fn kind(&self, q: &Run, k: usize, f: i32) -> K { if q.k[k] == K::Door && (f < self.base || f >= self.attic) { K::Ribbon } else { q.k[k] } }
    fn openings(&self, r: usize, k0: usize, k1: usize, f: i32) -> Vec<Op> {
        let q = &self.runs[r];
        let (z, walk) = (zf(f), q.lo > 0 && f == q.lo); // from a terrace people walk in
        let mut out: Vec<Op> = vec![];
        for k in k0..k1 {
            let (u0, u1, kind) = (q.us[k], q.us[k + 1], self.kind(q, k, f));
            let side = |s: i32| { // how much brick stands beside it
                let e = k as i32 + s;
                if e < k0 as i32 || e >= k1 as i32 { match self.end(q.di, q.c[k], s, f) { 1 => cl((u1 - u0) * 0.24, 0.55, 1.0), 0 => 0.4, _ => 0.5 } }
                else if kind == K::Door { 0.42 } else if self.kind(q, e as usize, f) == K::Ribbon { 0.0 } else { 0.3 }
            };
            let s = z + if kind == K::Door || walk { 0.12 } else { SILL };
            if kind == K::Single { let (c, h) = ((u0 + u1) / 2.0, cl((u1 - u0) / 2.0 - 0.45, 0.4, 0.8)); out.push(Op { a: c - h, b: c + h, s, door: walk, at: vec![] }); continue }
            let (a, b) = (u0 + side(-1), u1 - side(1));
            match out.last_mut() { Some(o) if kind == K::Ribbon && a == u0 && k > k0 => { o.b = b; o.at.push(u0) } _ => out.push(Op { a, b, s, door: kind == K::Door || walk, at: vec![] }) }
        }
        out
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
        let (w, di, lo, n, hi, k) = { let q = &self.runs[r]; (q.w, q.di, q.lo, q.c.len(), q.hi.clone(), q.k.clone()) };
        // floors that are alike are drawn together: a new stack begins where the wall gets narrower or its bays change
        let mut cuts = hi.clone();
        cuts.extend([lo.max(1), if lo > 0 { lo + 1 } else { self.base }, self.attic]);
        cuts.retain(|f| *f >= lo.max(1) && hi.iter().any(|h| h >= f));
        cuts.sort_unstable();
        cuts.dedup();
        for c in cuts.windows(2) { for (a, b) in spans(n, |i| hi[i] > c[0], |_, _| true) { self.storeys(r, a, b, c[0], c[1]) } }
        for (a, b) in spans(n, |_| true, |a, b| hi[a] == hi[b]) { self.cap(r, a, b) }
        for i in 0..n { if k[i] == K::Door { for f in self.base..hi[i].min(self.attic) { let q = &self.runs[r]; let (a, b) = (q.us[i] + 0.2, q.us[i + 1] - 0.2); self.balcony(&w, a, b, zf(f)) } } }
        if lo > 0 { return }
        // a stone string over the ground floor, one over the whole base and one under the top floor
        let e = |i: usize, s: i32| if self.end(di, self.runs[r].c[i], s, 0) == 1 { 0.1 } else { 0.0 };
        let (p, q) = (-e(0, -1), self.runs[r].us[n] + e(n - 1, 1));
        for z in [Some(GH - 0.58), (self.base > 1).then(|| zf(self.base) - 0.12), (self.attic < self.n).then(|| zf(self.attic) - 0.12)].into_iter().flatten() {
            match self.m.l { 0 => self.bx(&w, "Trim", p, q, 0.0, 0.1, z, z + 0.22, "k"), 1 => self.skin(&w, "Trim", p, q, 0.0, 0.1, z, z + 0.22, "ft"), _ => self.q(&w, "Trim", p, q, 0.06, z - 0.04, z + 0.26) }
        }
    }
    /// The wall of the floors f0 to f1, which have the same openings. What runs up between and behind the spandrels is one
    /// piece: the brick beside the openings, their glass, piers and frames.
    fn storeys(&mut self, r: usize, k0: usize, k1: usize, f0: i32, f1: i32) {
        let (w, di, lo, u0, u1, top) = { let q = &self.runs[r]; (q.w, q.di, q.lo, q.us[k0], q.us[k1], zf(q.hi[k0]) + PAR) };
        let (ops, t, n, stone) = (self.openings(r, k0, k1, f0), zf(f0) + HEAD, f1 - f0, f0 < self.base);
        let up = FL * (n - 1) as f64;
        if self.m.l == 2 { // the glass lies on the wall, smaller by the shadow round it, a strip for its frames in every bay; over it at every floor a band of brick and one for the sills
            let (g, less) = (if di > 1 { 0.22 } else { 0.16 }, [0.12, 0.2, 0.32, 0.32][di]);
            let (s, t) = (ops.iter().map(|o| o.s).fold(0.0, f64::max) + g, t - g * 0.6 - less);
            for o in &ops {
                self.gl(&w, "Glass", o.a + g, o.b - g, 0.05, s, t + up, top);
                let mut a = o.a;
                for b in o.at.iter().copied().chain([o.b]) { let c = (a + b) / 2.0; self.q(&w, "Frame", c - 0.16, c + 0.16, 0.1, s, t + up); a = b }
            }
            for f in 0..n { let z = FL * f as f64; if f > 0 { self.q(&w, "WallF", u0, u1, 0.12, t + z - FL, s + z) } self.q(&w, "Trim", u0, u1, 0.16, s + z - 0.04, s + z + 0.2) }
            return;
        }
        let mat = if stone { "Stone" } else { "Wall" };
        let mut y = if f0 > lo.max(1) { t - FL } else if lo == 0 { GH - 0.5 } else { zf(f0) };
        if lo == 0 && f0 == self.base && f0 > 1 { self.q(&w, "Stone", u0, u1, 0.0, y, zf(f0)); y = zf(f0) }
        let mut u = u0;
        for o in &ops {
            self.q(&w, mat, u, o.a, 0.0, y, t + up);
            u = o.b;
            for f in 0..n { let z = FL * f as f64; self.q(&w, mat, o.a, o.b, 0.0, if f == 0 { y } else { t + z - FL }, o.s + z) }
            self.window(&w, o, t, top, di > 1, n);
        }
        self.q(&w, mat, u, u1, 0.0, y, t + up)
    }
    /// The top of a stretch of wall: over the roof a thin slab for a cornice, and the parapet on it; over a terrace a low
    /// parapet with a rail.
    fn cap(&mut self, r: usize, k0: usize, k1: usize) {
        let (w, di, lo, u0, u1, hi, c) = { let q = &self.runs[r]; (q.w, q.di, q.lo, q.us[k0], q.us[k1], q.hi[k0], [q.c[k0], q.c[k1 - 1]]) };
        // 1 at a corner or over a lower part, 0 where it goes on, -1 against a higher wall
        let over = |c: (i32, i32), s: i32| { let e = self.end(di, c, s, hi - 1); let d = DIRS[di].0; let h = self.hh(c.0 + d[0] * s, c.1 + d[1] * s); if e != 0 { e } else { (hi - h).signum() } };
        let (e0, e1) = (over(c[0], -1), over(c[1], 1));
        let ends = |a: f64, b: f64| (u0 - if e0 == 1 { a } else { 0.0 }, u1 + if e1 == 1 { b } else { 0.0 });
        let (main, z, l) = (hi == self.n, zf(hi), self.m.l);
        let zt = z + if main { PAR } else { LOW } - 0.12;
        if l == 2 { let y = if lo == 0 { GH - 0.5 } else { zf(lo) }; let b = if lo == 0 && self.base > 1 { zf(self.base) } else { y }; self.q(&w, "Stone", u0, u1, 0.0, y, b); self.q(&w, "WallF", u0, u1, 0.0, b, zt) } else { self.q(&w, "Wall", u0, u1, 0.0, zf(hi - 1) + HEAD, zt) }
        self.skin(&w, "Wall", u0, u1, -TH, 0.0, z, zt + if l == 0 { 0.0 } else { 0.12 }, "k");
        let (p, q) = ends(0.05, 0.05);
        if l == 0 { self.bx(&w, "Trim", p, q, -TH - 0.05, 0.05, zt, zt + 0.12, "") } else { self.lid(&w, "Trim", p, q, -TH - 0.05, 0.05, zt + 0.12); self.q(&w, "Trim", p, q, 0.05, zt - 0.02, zt + 0.12) }
        if !main { match l { 0 => self.rail(&w, u0 + 0.15, u1 - 0.15, z), 1 => self.lid(&w, "Metal", u0 + 0.15, u1 - 0.15, -0.24, -0.08, zt + 0.14), _ => {} } return }
        // south and north run round the corners, east and west lie between them
        let o = out(di);
        let (p, q) = if di % 2 == 0 { ends(out((di + 3) % 4), out((di + 1) % 4)) } else { (u0, u1) };
        match l { 0 => self.bx(&w, "Trim", p, q, 0.0, o, z - 0.1, z + 0.18, "k"), 1 => self.skin(&w, "Trim", p, q, 0.0, o, z - 0.1, z + 0.18, "ftlr"), _ => self.skin(&w, "Trim", p, q, 0.0, o, z - 0.14, z + 0.2, "ft") }
        // it rises over the way in, in the middle of a long front
        for m in self.runs[r].mid.clone() {
            if di > 1 || m < k0 + 1 || m + 1 >= k1 { continue }
            let (a, b, y) = (self.runs[r].us[m - 1] + 0.3, self.runs[r].us[m + 2] - 0.3, zt + 1.0);
            self.bx(&w, if l == 2 { "WallF" } else { "Wall" }, a, b, -TH, 0.05, zt + 0.12, y, "b");
            self.bx(&w, "Trim", a - 0.08, b + 0.08, -TH - 0.05, 0.13, y, y + 0.14, "");
        }
    }
    /// A thin rail on the parapet of a terrace.
    fn rail(&mut self, w: &Wall, a: f64, b: f64, z: f64) {
        self.bx(w, "Metal", a, b, -0.18, -0.12, z + 1.06, z + 1.12, ""); self.bx(w, "Metal", a, b, -0.17, -0.13, z + 0.83, z + 0.87, "lr");
        let n = rnd((b - a) / 1.9).max(1);
        for i in 0..=n { let u = a + 0.03 + (b - a - 0.06) * i as f64 / n as f64; self.bx(w, "Metal", u - 0.03, u + 0.03, -0.18, -0.12, z + LOW, z + 1.06, "bt") }
    }
    /// Glass in a pocket of the wall, dark piers on the bay lines, a broad fixed pane between two that open, or doors: the
    /// same on `n` floors, of which this one is the lowest.
    fn window(&mut self, w: &Wall, o: &Op, t: f64, top: f64, quiet: bool, n: i32) {
        let (near, fine) = (self.m.l == 0, self.m.l == 0 && (self.busy < 2 || o.s < GH));
        let (a, b, s, end) = (o.a, o.b, o.s, t + FL * (n - 1) as f64);
        // in the stone base the sides are stone too, and what is set into it has no brick's colour
        let (wall, pier, vent) = if s < zf(self.base) { ("Stone", "Accent2", "DeckF") } else { ("Wall", "Pier", "Pier") };
        for (p, q) in [([a, 0.0], [a, -REC]), ([b, -REC], [b, 0.0])] { self.m.quad(wall, w.at(p[0], p[1], s), w.at(q[0], q[1], s), w.at(q[0], q[1], end), w.at(p[0], p[1], end)) }
        // (without sills and soffits the glass goes on behind the wall)
        if fine { self.gl(w, "Glass", a, b, -REC, s, end, top) } else { self.gl(w, "Glass", a, b, -REC, s - 0.2, end + 0.35, top) }
        const P: f64 = 0.17;
        let g = if quiet { 0.12 } else if self.busy > 1 { 0.06 } else { 0.1 }; // (from afar; lit flat from behind, the thin frames count for more)
        for u in &o.at { if near { self.bx(w, pier, u - P, u + P, -REC, -0.06, s, end, "kbt") } else { self.q(w, pier, u - P, u + P, -0.06, s, end) } }
        let mut cut = vec![a];
        cut.extend(&o.at);
        cut.push(b);
        let mut panes = vec![]; // between two piers: from, to, how wide the pane that opens is
        for i in 1..cut.len() {
            let (p, q) = (cut[i - 1] + if i > 1 { P } else { 0.0 }, cut[i] - if i + 1 < cut.len() { P } else { 0.0 });
            let l = q - p;
            let e = cl(l * 0.25, 0.6, 0.95);
            let lines: Vec<f64> = if o.door { let n = rnd(l / 1.25).max(2); (1..n).map(|i| p + l * i as f64 / n as f64).collect() } else if l < 1.9 { vec![p + l * 0.5] } else { vec![p + e, q - e] };
            for u in lines { if near { self.bx(w, "Frame", u - 0.045, u + 0.045, -REC, -REC + 0.09, s, end, "kbt") } else { self.q(w, "Frame", u - g, u + g, -REC + 0.05, s, end) } }
            if !o.door && !quiet { panes.push((p, q, if l < 1.9 { 0.0 } else { e })) }
        }
        if fine { for (p, q, k) in [(a, a + 0.07, "kbtl"), (b - 0.07, b, "kbtr")] { self.bx(w, "Frame", p, q, -REC, -REC + 0.09, s, end, k) } }
        for f in 0..n {
            let (s, t) = (s + FL * f as f64, t + FL * f as f64);
            if !fine {
                let (o, z) = if o.door { (0.0, s) } else { (0.06, s - 0.1) };
                self.m.quad("Trim", w.at(a, o, z), w.at(b, o, z), w.at(b, 0.09 - REC, s), w.at(a, 0.09 - REC, s)); // the sill's front and top in one
                if self.busy < 2 { self.q(w, "Frame", a, b, 0.05 - REC, s - 0.05, s + 0.22) }
                else if near && self.busy < 3 { for (z0, z1) in [(s, s + 0.08), (t - 0.08, t)] { self.q(w, "Frame", a, b, 0.09 - REC, z0, z1) } }
                continue;
            }
            self.lid(w, "Trim", a, b, -REC, 0.0, s);
            self.m.quad(wall, w.at(a, -REC, t), w.at(b, -REC, t), w.at(b, 0.0, t), w.at(a, 0.0, t));
            self.bx(w, "Frame", a, b, -REC, -REC + 0.09, t - 0.08, t, "klrt"); self.bx(w, "Frame", a, b, -REC, -REC + 0.09, s, s + 0.08, "klrb");
            if !o.door { self.bx(w, "Trim", a - 0.05, b + 0.05, 0.0, 0.09, s - 0.11, s, "k") }
            // the lower panes that tilt, and the sleeve of the air conditioner under one of them
            for (p, q, e) in &panes {
                if self.busy < 1 && *e > 0.0 { let z = s + (t - s) * 0.3; for (p, q) in [(*p, p + e), (q - e, *q)] { self.bx(w, "Frame", p, q, -REC, -REC + 0.07, z - 0.035, z + 0.035, "klr") } }
                if s > GH { self.m.close_up(|m| m.quad(vent, w.at(p + 0.08, 0.012, s - 0.62), w.at(p + 0.74, 0.012, s - 0.62), w.at(p + 0.74, 0.012, s - 0.22), w.at(p + 0.08, 0.012, s - 0.22))) }
            }
        }
    }
    // ---------------------------------------------------------------- balconies
    fn balcony(&mut self, w: &Wall, a: f64, b: f64, z: f64) {
        let (z0, z1, h0, h1, dep) = (z - 0.16, z + 0.06, z + 0.15, z + 1.02, DEP);
        match self.m.l {
            0 if self.busy < 3 => {
                self.bx(w, "Trim", a, b, 0.0, dep, z0, z1, "kt"); self.lid(w, "Deck", a, b, 0.0, dep, z1);
                self.bx(w, "Accent", a, b, dep - 0.09, dep - 0.02, h0, h1, "");
                for (p, q) in [(a + 0.02, a + 0.09), (b - 0.09, b - 0.02)] { self.bx(w, "Accent", p, q, 0.0, dep - 0.09, h0, h1, "fk") }
                // the rail on top, the posts between the panels
                self.bx(w, "Metal", a, b, dep - 0.11, dep, h1 + 0.04, h1 + 0.1, "");
                for p in [a, b - 0.11] { self.bx(w, "Metal", p, p + 0.11, 0.0, dep - 0.11, h1 + 0.04, h1 + 0.1, "fk") }
                let n = rnd((b - a) / [1.15, 1.7, 3.4][self.busy as usize]).max(1);
                let w = *w;
                self.m.close_up(|m| for i in 0..=n { let u = a + 0.04 + (b - a - 0.08) * i as f64 / n as f64; m.obox("Metal", w.at(u, dep - 0.0025, z0 + 0.1), [w.d[0], w.d[1], 0.0], [-w.o[0], -w.o[1], 0.0], [0.0, 0.0, 1.0], 0.05, 0.035, h1 + 0.04 - z0 - 0.1, "kbt") });
                self.living(&w, a, b, z1);
            }
            0 | 1 => {
                let plain = self.busy > 1; // a box without a slit between its slab and its panels
                if !plain { self.skin(w, "Trim", a, b, 0.0, dep, z0, z1, "flr") }
                self.lid(w, "Deck", a, b, 0.0, dep, z1);
                self.skin(w, "Accent", a, b, 0.0, dep, if plain { z0 } else { h0 }, h1, "flr"); self.skin(w, "Accent", b, a, 0.0, dep, if plain { z1 } else { h0 }, h1, "lr"); // sheets with two sides
                self.q(w, "Accent", b, a, dep - 0.004, if plain { z1 } else { h0 }, h1);
                self.lid(w, "Metal", a, b, dep - 0.19, dep, h1 + 0.1); // (broader, for the rails at the two sides)
            }
            _ => { let h1 = h1 - 0.1; self.skin(w, "BalF", a, b, 0.0, dep, z0, h1, if self.busy > 1 { "f" } else { "flr" }); self.lid(w, "DeckF", a, b, 0.0, dep, h1) } // closed, its lid as dark as the floor in it
        }
    }
    /// What people keep on a balcony: now and then a table with two chairs, or one shrub in a tub.
    fn living(&mut self, w: &Wall, a: f64, b: f64, z: f64) {
        let mut t = Dice::at(w.at(a, 0.0, z));
        let (r, v) = (t.f(), a + 0.8 + (b - a - 1.6).max(0.0) * t.f());
        if self.busy > 1 || r > 0.5 { return }
        if r < 0.14 { let p = w.at(v, 0.5, z); self.tub(p[0], p[1], z, 0.26, 0.75); return }
        self.table(w, v, 0.58, z)
    }
    fn table(&mut self, w: &Wall, v: f64, o: f64, z: f64) {
        let was = std::mem::replace(&mut self.m.fine, true);
        self.bx(w, "Trim", v - 0.3, v + 0.3, o - 0.28, o + 0.28, z + 0.68, z + 0.73, ""); self.bx(w, "Metal", v - 0.04, v + 0.04, o - 0.04, o + 0.04, z, z + 0.68, "bt");
        for s in [-0.62, 0.62] { self.bx(w, "Wood", v + s - 0.21, v + s + 0.21, o - 0.21, o + 0.21, z + 0.4, z + 0.46, ""); let k = v + s * 1.32; self.bx(w, "Wood", k - 0.03, k + 0.03, o - 0.21, o + 0.21, z, z + 0.85, "") }
        self.m.fine = was;
    }
    // ---------------------------------------------------------------- a little green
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
    /// The roof: the pavilion stands at the back, in the middle; all before it is left for the game's rooftops.
    fn top(&mut self, [a, b, c, d]: [f64; 4], z: f64) {
        let (w, l) = (c - a, d - b);
        let mut y = d;
        if w > 5.8 && l > 8.0 {
            let (h, pd, x) = (cl(w * 0.2, 2.3, 6.5), cl(l * 0.3, 3.0, 5.2), (a + c) / 2.0);
            y = d - 0.7 - pd;
            self.pavilion(x - h, y, x + h, d - 0.7, z);
            y -= 1.1;
        }
        if y - b > 1.2 { self.info.trays.push(Tray { x0: a, y0: b, x1: c, y1: y, z }) } else { self.info.eaves = z }
    }
    /// A thin curved shell in the measures of a wall: it arches along u and reaches from o0 to o1.
    #[allow(clippy::too_many_arguments)]
    fn shell(&mut self, w: &Wall, mat: &str, edge: &str, u0: f64, u1: f64, o0: f64, o1: f64, z: f64, th: f64, rise: f64) {
        let n = self.m.pick(10, 6, 4);
        let p: Vec<V2> = (0..=n).map(|i| { let s = i as f64 / n as f64; [u0 + (u1 - u0) * s, z + rise * 4.0 * s * (1.0 - s)] }).collect();
        for q in p.windows(2) {
            let ([a, c], [b, e]) = (q[0], q[1]);
            self.m.quad(mat, w.at(a, o1, c + th), w.at(b, o1, e + th), w.at(b, o0, e + th), w.at(a, o0, c + th));
            self.m.quad(edge, w.at(a, o1, c), w.at(b, o1, e), w.at(b, o1, e + th), w.at(a, o1, c + th));
            self.m.quad(edge, w.at(b, o0, e), w.at(a, o0, c), w.at(a, o0, c + th), w.at(b, o0, e + th));
            if self.m.l < 2 { self.m.quad(edge, w.at(a, o0, c), w.at(b, o0, e), w.at(b, o1, e), w.at(a, o1, c)) }
        }
        self.skin(w, edge, u0, u0, o0, o1, z, z + th, "l"); self.skin(w, edge, u1, u1, o0, o1, z, z + th, "r");
    }
    /// The one house on the roof: brick at the back and the sides, glass to the south, under a low arch; the chimney of the
    /// boilers stands behind it.
    fn pavilion(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        let (l, h, over, near) = (x1 - x0, 2.75, 0.7, self.m.near());
        let (full, rise) = (l + 2.0 * over, cl(l * 0.13, 0.5, 1.3));
        let arch = |x: f64| { let s = (x - x0 + over) / full; rise * 4.0 * s * (1.0 - s) };
        let n = self.m.pick(10, 6, 4);
        let mut line: Vec<f64> = (0..=n).map(|i| x0 - over + full * i as f64 / n as f64).filter(|x| *x > x0 + 0.02 && *x < x1 - 0.02).collect();
        line.insert(0, x0); line.push(x1);
        // (between two of its corners the shell is straight, and so is the wall under it)
        let under = |x: f64| { let t = ((x - x0 + over) / full * n as f64).floor().min(n as f64 - 1.0); let (a, b) = (x0 - over + full * t / n as f64, x0 - over + full * (t + 1.0) / n as f64); arch(a) + (arch(b) - arch(a)) * (x - a) / (b - a) + 0.02 };
        for (y, front) in [(y0, true), (y1, false)] {
            let mut p: Vec<V3> = vec![[x0, y, z], [x1, y, z]];
            p.extend(line.iter().rev().map(|x| [*x, y, z + h + under(*x)]));
            if !front { p.reverse() }
            let uv: Vec<V2> = p.iter().map(|q| [q[0], q[2]]).collect();
            self.m.poly_uv("Wall", &p, &uv, [0.0; 2]);
        }
        let s = Wall { a: [x0, y0], d: [1.0, 0.0], o: [0.0, -1.0] };
        for (w, x) in [(Wall { a: [x0, y1], d: [0.0, -1.0], o: [-1.0, 0.0] }, x0), (Wall { a: [x1, y0], d: [0.0, 1.0], o: [1.0, 0.0] }, x1)] {
            self.q(&w, "Wall", 0.0, y1 - y0, 0.0, z, z + h + under(x));
            let m = (y1 - y0) / 2.0;
            self.gl(&w, "Glass", m - 0.6, m + 0.6, 0.03, z + 1.0, z + 2.3, z + h);
            if near { for p in [m - 0.68, m - 0.04, m + 0.6] { self.bx(&w, "Frame", p, p + 0.08, 0.0, 0.08, z + 0.92, z + 2.38, "k") } self.bx(&w, "Trim", m - 0.75, m + 0.75, 0.0, 0.12, z + 0.8, z + 0.92, "k") }
        }
        let (a, b) = (0.45, l - 0.45);
        self.gl(&s, "Glass", a, b, 0.05, z + 0.12, z + h - 0.1, z + h);
        if near {
            let n = rnd((b - a) / 1.1).max(2);
            for i in 0..=n { let u = a + (b - a) * i as f64 / n as f64; self.bx(&s, "Frame", u - 0.05, u + 0.05, 0.0, 0.12, z, z + h, "kb") }
            self.bx(&s, "Frame", a, b, 0.0, 0.12, z + h - 0.1, z + h, "k"); self.bx(&s, "Frame", a, b, 0.0, 0.12, z, z + 0.12, "kb");
        }
        self.shell(&s, "Shell", "Trim", -over, l + over, -(y1 - y0) - 0.4, 0.95, z + h, 0.2, rise);
        let x = x0 + l * 0.24;
        self.m.bx("Wall", x - 0.6, y1 - 1.0, z + h, x + 0.6, y1 - 0.2, z + h + 2.5, "b"); self.m.bx("Trim", x - 0.68, y1 - 1.08, z + h + 2.5, x + 0.68, y1 - 0.12, z + h + 2.66, "b");
        self.flat("Metal", x - 0.38, y1 - 0.82, x + 0.38, y1 - 0.38, z + h + 2.68);
    }
    // ---------------------------------------------------------------- the ground
    fn front(&self, r: usize) -> bool { self.runs[r].di < 2 && self.runs[r].lo == 0 }
    fn ground(&mut self) {
        let (hw, hd) = (self.w / 2.0, self.d / 2.0);
        self.m.bx("Pave", -hw, -hd, 0.0, hw, hd, PV, "b");
        // people go in at the middle of the front; beside shops at its west end, if it is not a long one
        let r = (0..self.runs.len()).find(|r| self.front(*r)).unwrap();
        let (m, mid) = (self.runs[r].c.len(), &self.runs[r].mid);
        self.entry = if let Some(k) = mid.get(mid.len() / 2) { (r, *k, k + 1) } else if self.gr == 2 { (r, 0, 1) } else if m % 2 == 0 { (r, m / 2 - 1, m / 2 + 1) } else { (r, m / 2, m / 2 + 1) };
        for r in 0..self.runs.len() {
            if self.runs[r].lo > 0 { continue }
            let (n, front) = (self.runs[r].c.len(), self.front(r));
            for k in 0..n {
                let (w, u0, u1, di, c) = { let q = &self.runs[r]; (q.w, q.us[k], q.us[k + 1], q.di, q.c[k]) };
                let (e0, e1) = (self.end(di, c, -1, 0) == 1, self.end(di, c, 1, 0) == 1);
                if r == self.entry.0 && k >= self.entry.1 && k < self.entry.2 { if k == self.entry.1 { let b = self.runs[r].us[self.entry.2]; self.lobby(&w, u0, b, true) } }
                else if di == 0 && self.runs[r].mid.contains(&k) { self.lobby(&w, u0, u1, false) }
                else if self.gr == 2 && front { self.shop(&w, u0, u1, k + 2 * di, e0, e1) }
                else if self.gr == 3 && front && u1 - u0 > 2.4 { self.flat_front(&w, u0, u1, (k + di) % 2 == 0) }
                else { self.plain(&w, r, k, front, e0, e1) }
            }
            if self.gr != 2 && front { self.verge(r) }
        }
    }
    /// The stone round an opening from `a` to `b`, s to t, at the ground floor. From afar it is one piece, and what belongs
    /// in the opening lies flat on it.
    #[allow(clippy::too_many_arguments)]
    fn round(&mut self, w: &Wall, u0: f64, u1: f64, a: f64, b: f64, s: f64, t: f64) {
        if self.m.l == 2 { self.q(w, "Stone", u0, u1, 0.0, PV, GH - 0.5); return }
        self.q(w, "Stone", u0, u1, 0.0, t, GH - 0.5);
        self.q(w, "Stone", u0, a, 0.0, PV, t); self.q(w, "Stone", b, u1, 0.0, PV, t); self.q(w, "Stone", a, b, 0.0, PV, s);
    }
    /// A quiet bay: a window of a ground floor flat, high up, over a granite plinth; at the back also the service door.
    fn plain(&mut self, w: &Wall, r: usize, k: usize, front: bool, e0: bool, e1: bool) {
        let (u0, u1, di) = { let q = &self.runs[r]; (q.us[k], q.us[k + 1], q.di) };
        let (l, m) = (u1 - u0, (u0 + u1) / 2.0);
        let h = if front { cl(l / 2.0 - 0.75, 0.4, 1.35) } else { cl(l / 2.0 - 0.9, 0.4, 0.95) };
        let (s, t, back) = (if front { 1.35 } else { 1.7 }, 3.2, di == 2 && k == 0 && l > 2.1);
        let (p, q) = (if e0 { u0 - 0.06 } else { u0 }, if e1 { u1 + 0.06 } else { u1 });
        let foot = |me: &mut Self, p: f64, q: f64| if me.m.l == 2 { me.q(w, "Base", p, q, 0.05, PV, 0.75) } else { me.bx(w, "Base", p, q, 0.0, 0.06, PV, 0.75, "k") };
        if back { // the way out at the back
            foot(self, p, m - 0.8); foot(self, m + 0.8, q);
            self.round(w, u0, u1, m, m, PV, 2.6);
            self.door(w, m, 0.02, 1.3, 2.3, "Pier", 1); self.bx(w, "Trim", m - 1.0, m + 1.0, 0.0, 0.3, 2.75, 2.88, "k");
            if self.m.near() { self.lamp(w, m + 1.05, 2.1) }
            return;
        }
        foot(self, p, q);
        self.round(w, u0, u1, m - h, m + h, s, t);
        if self.m.l == 2 { self.gl(w, "Glass", m - h + 0.15, m + h - 0.15, 0.05, s + 0.1, t - 0.2, 4.0); return }
        self.window(w, &Op { a: m - h, b: m + h, s, door: false, at: vec![] }, t, 4.0, !front, 1)
    }
    /// What lies between the wall and the pavement: a clipped hedge behind a stone kerb, for flats with doors of their own
    /// behind an iron railing.
    fn verge(&mut self, r: usize) {
        let (w, us, di) = { let q = &self.runs[r]; (q.w, q.us.clone(), q.di) };
        let (o, n) = (if di == 0 { MS } else { ME } - 0.06, us.len() - 1);
        for k in 0..n {
            if di == 0 && self.runs[r].mid.contains(&k) || r == self.entry.0 && k >= self.entry.1 && k < self.entry.2 { continue }
            // (the hedge goes round the corners)
            let (mut a, mut b) = (us[k], us[k + 1]);
            if k == 0 && di == 0 { a -= MB - 0.06 }
            if k == n - 1 && di == 0 { b += ME - 0.06 }
            // the way to a flat's own door goes through
            let door = self.gr == 3 && us[k + 1] - us[k] > 2.4;
            let gap = if door { let u = if (k + di) % 2 == 0 { us[k] + 1.15 } else { us[k + 1] - 1.15 }; vec![(a, u - 0.7), (u + 0.7, b)] } else { vec![(a, b)] };
            for (p, q) in gap {
                if q - p < 0.4 { continue }
                let g = o - 0.62;
                let (x, y) = (w.at(p, g, 0.0), w.at(q, o - 0.08, 0.0));
                let [x0, y0, x1, y1] = [x[0].min(y[0]), x[1].min(y[1]), x[0].max(y[0]), x[1].max(y[1])];
                if self.m.l == 2 { self.skin(&w, "GreenF", p, q, g - 0.06, o, PV, 0.95, "ft") } else { self.bx(&w, "Stone", p, q, g - 0.06, o, PV, PV + 0.2, "b"); self.hedge(x0 + 0.03, y0 + 0.03, x1 - 0.03, y1 - 0.03, PV + 0.2, 0.62) }
                if self.gr == 3 && self.m.near() { self.railing(&w, p, q, o - 0.035) }
            }
        }
    }
    /// Iron bars, as before every old house of the town.
    fn railing(&mut self, w: &Wall, p: f64, q: f64, o: f64) {
        let (z, h) = (PV + 0.2, 0.95);
        self.bx(w, "Metal", p, q, o - 0.02, o + 0.02, z + h - 0.1, z + h - 0.05, ""); self.bx(w, "Metal", p, q, o - 0.02, o + 0.02, z + 0.08, z + 0.13, "");
        let n = rnd((q - p) / [0.16, 0.24, 0.5, 1.2][self.busy as usize]).max(1);
        let w = *w;
        self.m.close_up(|m| for i in 0..=n {
            let u = p + 0.02 + (q - p - 0.04) * i as f64 / n as f64;
            let (a, b, t) = (u - 0.016, u + 0.016, z + h);
            m.quad("Metal", w.at(a, o, z), w.at(b, o, z), w.at(b, o, t), w.at(a, o, t)); m.quad("Metal", w.at(b, o, z), w.at(a, o, z), w.at(a, o, t), w.at(b, o, t));
        });
    }
    #[allow(clippy::too_many_arguments)]
    fn door(&mut self, w: &Wall, u: f64, o: f64, wd: f64, hh: f64, mat: &str, leaves: i32) {
        let (h, z) = (wd / 2.0, PV);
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
    /// The glazed lobby, lit; before the main one the canvas canopy on brass poles that reaches to the kerb.
    fn lobby(&mut self, w: &Wall, u0: f64, u1: f64, main: bool) {
        let (a, b, t, dp) = (u0 + 0.5, u1 - 0.5, 3.2, 1.1);
        let m = (a + b) / 2.0;
        self.round(w, u0, u1, a, b, PV, t);
        self.way_in(w, m, 0.0, !main as u8);
        if self.m.l == 2 { self.q(w, "Lit", a, b, 0.05, PV, t) } else { self.jamb(w, "Trim", a, b, 0.0, dp, PV, t, "Path"); self.q(w, "Lit", a, b, -dp, PV, t) }
        self.door(w, m, if self.m.l == 2 { 0.05 } else { -0.35 }, 1.9f64.min(b - a - 0.2), 2.35, "Door", 2);
        if self.m.l < 2 { self.gl(w, "Glass", m - 1.0, m + 1.0, -0.36, PV + 2.45, t, 4.0) }
        if self.m.near() {
            for (p, q) in [(a, m - 1.05), (m + 1.05, b)] {
                if q - p < 0.35 { continue }
                let n = rnd((q - p) / 1.3).max(1);
                for i in 0..=n { let u = cl(p + (q - p) * i as f64 / n as f64, p + 0.04, q - 0.04); self.bx(w, "Brass", u - 0.04, u + 0.04, -0.4, -0.28, PV, t, "bt") }
                self.bx(w, "Base", p, q, -0.45, -0.28, PV, PV + 0.35, "kb"); self.bx(w, "Brass", p, q, -0.4, -0.28, PV + 2.35, PV + 2.45, "klr");
                let c = (p + q) / 2.0; // a picture in the light, a bench under it
                if q - p > 0.9 { self.bx(w, "Accent2", c - 0.5, c + 0.5, -dp, -dp + 0.05, 1.45, 2.4, "k"); self.bx(w, "Wood", c - 0.6, c + 0.6, -dp, -dp + 0.4, PV + 0.36, PV + 0.46, "k") }
            }
            for s in [-1.0, 1.0] { let u = m + s * ((b - a) / 2.0 + 0.24); self.lamp(w, u, 2.15) }
        }
        let gap = (u1 - u0) / 2.0 - 0.45;
        if main { self.canopy(w, m, gap.min(1.45), MS + 1.5) } else { self.bx(w, "Can", m - gap, m + gap, 0.0, 0.95, 3.22, 3.4, "k") }
        for s in [-1.0, 1.0] { if main && gap > 2.0 { let p = w.at(m + s * 1.95, 0.55, 0.0); self.tub(p[0], p[1], PV, 0.33, 1.0) } }
    }
    fn canopy(&mut self, w: &Wall, m: f64, h: f64, to: f64) {
        let (z, rise, n, l) = (2.66, 0.52, self.m.pick(8, 6, 3), self.m.l);
        let p: Vec<V2> = (0..=n).map(|i| { let t = PI * i as f64 / n as f64; [m - h * t.cos(), z + rise * t.sin()] }).collect();
        for q in p.windows(2) {
            self.m.quad("Can", w.at(q[0][0], to, q[0][1]), w.at(q[1][0], to, q[1][1]), w.at(q[1][0], 0.02, q[1][1]), w.at(q[0][0], 0.02, q[0][1]));
            if l == 0 { let d = 0.03; self.m.quad("Can", w.at(q[1][0], to, q[1][1] - d), w.at(q[0][0], to, q[0][1] - d), w.at(q[0][0], 0.02, q[0][1] - d), w.at(q[1][0], 0.02, q[1][1] - d)) }
        }
        // the front is closed, a strip hangs down all round
        let mut f: Vec<V3> = vec![w.at(m - h, to, z - 0.24), w.at(m + h, to, z - 0.24)];
        f.extend(p.iter().rev().map(|q| w.at(q[0], to, q[1])));
        self.m.poly("Can", &f);
        self.skin(w, "Can", m - h, m + h, 0.02, to, z - 0.24, z, "lr"); self.skin(w, "Can", m + h, m - h, 0.02, to, z - 0.24, z, "lr");
        if l > 0 { return }
        f.reverse();
        self.m.poly("Can", &f);
        self.skin(w, "Trim", m - h - 0.01, m + h + 0.01, 0.02, to + 0.01, z - 0.18, z - 0.13, "flr");
        for s in [-1.0, 1.0] { let q = w.at(m + s * (h - 0.06), to - 0.12, 0.0); self.m.prism("Brass", &ngon(q[0], q[1], 0.04, 6, 0.0), 0.0, z + 0.05, None, None) }
    }
    /// A shop: a lit window with goods in it, a door in a dark colour, a canvas awning, and over it the board for its name.
    fn shop(&mut self, w: &Wall, u0: f64, u1: f64, no: usize, c0: bool, c1: bool) {
        let (a, b, t, o) = (u0 + if c0 { 0.5 } else { 0.22 }, u1 - if c1 { 0.5 } else { 0.22 }, 2.85, -0.3);
        self.round(w, u0, u1, a, b, PV, t);
        if self.m.l < 2 { for (p, q) in [(if c0 { u0 - 0.06 } else { u0 }, a), (b, if c1 { u1 + 0.06 } else { u1 })] { self.bx(w, "Base", p, q, 0.0, 0.06, PV, 0.75, "kb") } }
        let left = no % 2 == 0;
        let dw = 1.15f64.min((b - a) * 0.5);
        let m = if left { a + 0.1 + dw / 2.0 } else { b - 0.1 - dw / 2.0 };
        let (ga, gb) = if left { (m + dw / 2.0 + 0.12, b) } else { (a, m - dw / 2.0 - 0.12) };
        let (da, db) = if left { (a, ga) } else { (gb, b) };
        self.way_in(w, m, 0.0, 2 + no as u8);
        if self.m.l == 2 { self.gl(w, "Shop", a, b, 0.05, 0.4, t, 4.0) } else {
            self.jamb(w, "Frame", da, db, 0.0, 0.8, PV, t, "Path");
            self.gl(w, "Shop", da, db, -0.8, PV, t, 4.0);
            self.door(w, m, -0.72, dw, 2.25, if no % 3 == 1 { "Sign" } else { "Door" }, 1);
            self.bx(w, "Sign", ga, gb, o - 0.1, 0.02, PV, 0.55, "kblr");
            self.jamb(w, "Lit", ga, gb, 0.0, 1.0, 0.55, t, "Wood"); self.q(w, "Lit", ga, gb, -1.0, 0.55, t);
            if self.m.near() {
                let n = rnd((gb - ga) / 1.5).max(1);
                for i in 0..=n { let u = cl(ga + (gb - ga) * i as f64 / n as f64, ga + 0.04, gb - 0.04); self.bx(w, "Metal", u - 0.04, u + 0.04, -0.12, 0.0, 0.55, t, "kbt") }
                self.bx(w, "Metal", ga, gb, -0.12, 0.0, 2.28, 2.36, "klr");
                let wd = (gb - ga) / n as f64;
                if self.busy < 3 { for i in 0..n { self.goods(w, ga + wd * (i as f64 + 0.5), -0.45, 0.55, no + i as usize, wd) } }
            }
        }
        let (p, q) = (u0 + if c0 { 0.45 } else { 0.18 }, u1 - if c1 { 0.45 } else { 0.18 });
        self.awning(w, p, q, 2.98);
        // the blank board: the game writes the tenant's name on it
        let (z0, z1, out) = (3.06, 3.56, if self.m.l == 2 { 0.08 } else { 0.1 });
        if self.m.l == 2 { self.q(w, "Sign", p, q, out, z0, z1) } else { self.bx(w, "Sign", p, q, 0.0, out, z0, z1, "k") }
        if q - p < 1.6 { return }
        let c = w.at((p + q) / 2.0, out, 0.0);
        self.info.boards.push(Board { x: c[0], y: c[1], z: (z0 + z1) / 2.0, face: w.o[1].atan2(w.o[0]), w: q - p, h: z1 - z0 });
    }
    fn awning(&mut self, w: &Wall, a: f64, b: f64, z: f64) {
        let (to, lo, l) = (1.15, z - 0.72, self.m.l);
        self.m.quad("Can", w.at(a, to, lo), w.at(b, to, lo), w.at(b, 0.02, z), w.at(a, 0.02, z));
        self.q(w, "Can", a, b, to, lo - 0.22, lo);
        if l == 2 { return }
        for (u, right) in [(a, false), (b, true)] { let mut p = [w.at(u, to, lo), w.at(u, 0.02, lo), w.at(u, 0.02, z)]; if !right { p.reverse() } self.m.poly("Can", &p); if l == 0 { p.reverse(); self.m.poly("Can", &p) } }
        if l == 0 { self.m.quad("Can", w.at(b, to, lo - 0.03), w.at(a, to, lo - 0.03), w.at(a, 0.02, z - 0.03), w.at(b, 0.02, z - 0.03)); self.q(w, "Can", b, a, to - 0.01, lo - 0.22, lo); self.q(w, "Trim", a, b, to + 0.01, lo - 0.17, lo - 0.11) }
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
    /// A flat with its own door: a small porch, a wide window.
    fn flat_front(&mut self, w: &Wall, u0: f64, u1: f64, left: bool) {
        let m = if left { u0 + 1.15 } else { u1 - 1.15 };
        let (a, b) = if left { (m + 0.95, u1 - 0.5) } else { (u0 + 0.5, m - 0.95) };
        let (da, db, dt) = (m - 0.65, m + 0.65, 2.65);
        self.way_in(w, m, 0.0, 2);
        if self.m.l == 2 {
            self.round(w, u0, u1, da, db, PV, dt);
            self.q(w, "Pier", da, db, 0.05, PV, dt); self.skin(w, "Trim", da - 0.25, db + 0.25, 0.0, 0.8, 2.76, 2.94, "ft");
            if b - a > 0.7 { self.gl(w, "Glass", a, b, 0.05, 0.95, 3.0, 4.0) }
            return;
        }
        // stone: over the door, beside it, round the window
        self.q(w, "Stone", u0, u1, 0.0, 3.0, GH - 0.5);
        self.q(w, "Stone", da, db, 0.0, dt, 3.0);
        let (p, q) = if left { (u0, da) } else { (db, u1) };
        self.q(w, "Stone", p, q, 0.0, PV, 3.0);
        let (p, q) = if left { (db, u1) } else { (u0, da) };
        self.jamb(w, "Trim", da, db, 0.0, 0.5, PV, dt, "Path"); self.q(w, "Pier", da, db, -0.5, PV, dt);
        self.door(w, m, -0.42, 1.05, 2.3, if Dice::at(w.at(u0, 0.0, 0.0)).f() < 0.6 { "Door" } else { "Sign" }, 1);
        if b - a > 0.7 {
            self.q(w, "Stone", p, a, 0.0, PV, 3.0); self.q(w, "Stone", b, q, 0.0, PV, 3.0); self.q(w, "Stone", a, b, 0.0, PV, 0.95);
            self.window(w, &Op { a, b, s: 0.95, door: false, at: vec![] }, 3.0, 4.0, false, 1)
        } else { self.q(w, "Stone", p, q, 0.0, PV, 3.0) }
        self.bx(w, "Trim", da - 0.25, db + 0.25, 0.0, 0.8, 2.76, 2.94, "k");
        if self.m.near() { self.lamp(w, m + if left { -0.85 } else { 0.85 }, 2.0) }
    }
}
