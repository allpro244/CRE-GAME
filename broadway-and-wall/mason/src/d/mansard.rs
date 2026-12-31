//! GRAND MANSARD, after the Ansonia (1904) and the Dorilton (1902), Broadway, New York: a stone base, a calm middle with
//! stacks of bay windows and iron balconies, and a slate roof two or three storeys high that runs round the whole block.
//! One plan of bays runs from the shop windows to the dormers: every pier, niche, turret and pavilion falls on it.
//!
//! How it is put together: `plan` lays out the walls as `Side`s (a straight stretch with its bays), the niches, the turrets
//! and the roofs (`Mass`); then each is drawn in its turn, at the three levels of detail.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.45;
const GH: f64 = 4.9; // the ground floor
const REC: f64 = 0.26; // how deep windows sit
const PAVE: f64 = 0.10;
const CP: f64 = 0.72; // the quoined strip at a corner
/// a turret has nine panels of 40 degrees; its middle stands this share of its radius inside both walls, so that just five
/// of them show below the eaves
const TIN: f64 = 0.5736;
const Z: V3 = [0.0, 0.0, 1.0];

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
    fn n(&mut self, k: usize) -> usize { ((self.f() * k as f64) as usize).min(k.max(1) - 1) }
}

/// A wall in its own measures: u along it, o out of it, z up.
#[derive(Clone, Copy)]
struct Wall { a: V2, d: V2, o: V2 }
impl Wall {
    fn of(a: V2, b: V2) -> (Wall, f64) { let l = (b[0] - a[0]).hypot(b[1] - a[1]); let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; (Wall { a, d, o: [d[1], -d[0]] }, l) }
    fn at(&self, u: f64, o: f64, z: f64) -> V3 { let p = self.p(u, o); [p[0], p[1], z] }
    fn p(&self, u: f64, o: f64) -> V2 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o] }
    fn out(&self, o: f64) -> Wall { Wall { a: self.p(0.0, o), ..*self } }
    fn face(&self) -> f64 { self.o[1].atan2(self.o[0]) }
}
/// W: a window; B: a stack of bay windows
#[derive(Clone, Copy, PartialEq)]
enum Kind { W, B }
#[derive(Clone, Copy)]
struct Bay { u0: f64, u1: f64, k: Kind, /** counted from the nearer end of its part */ s: usize, /** a tall dormer stands over it */ tall: bool }
impl Bay {
    fn mid(&self) -> f64 { (self.u0 + self.u1) / 2.0 }
    fn w(&self) -> f64 { self.u1 - self.u0 }
    /// half the width of its window
    fn half(&self) -> f64 { cl(self.w() * 0.235, 0.46, 0.80) }
}
/// Who looks at a wall: a street, the back, a niche.
#[derive(Clone, Copy, PartialEq)]
enum Rank { Street, Back, Niche }
/// A straight stretch of wall: its bays, the solid strips between them (with quoins, or plain), the roof over it.
#[derive(Clone)]
struct Side { w: Wall, l: f64, bays: Vec<Bay>, strips: Vec<(f64, f64, bool)>, rank: Rank, roof: usize }
/// One roof over the walls inside `r` (x0, y0, x1, y1), `h` high, with `mf` storeys. The sides south, east, north, west lean in
/// where they are `shut`; where one is not, the roof runs on by `run` into its neighbour.
#[derive(Clone)]
struct Mass { r: [f64; 4], h: f64, mf: usize, lean: f64, bend: f64, shut: [bool; 4], run: f64 }
impl Mass {
    /// how far it has leaned in at height z over the eaves
    fn ins(&self, z: f64) -> f64 { 0.14 + (self.lean - 0.14) * (z / self.h).clamp(0.0, 1.0).powf(self.bend) }
    fn at(&self, z: f64) -> [f64; 4] { let e = |k: usize| if self.shut[k] { self.ins(z) } else { -self.run }; [self.r[0] + e(3), self.r[1] + e(0), self.r[2] - e(1), self.r[3] - e(2)] }
    /// its outline at height z, and whether it is closed
    fn line(&self, z: f64) -> (Vec<V2>, bool) { let p = rect_of(self.at(z)); match self.shut.iter().position(|s| !s) { None => (p, true), Some(i) => ((1..=4).map(|j| p[(i + j) % 4]).collect(), false) } }
    /// height of its lowest storey
    fn hb(&self) -> f64 { if self.mf == 1 { 3.1 } else { 3.45 } }
}
/// A niche: its mouth as a wall (u from 0 to `w`), its depth.
#[derive(Clone, Copy)]
struct Niche { m: Wall, w: f64, d: f64 }
#[derive(Clone, Copy)]
struct Turret { c: V2, r: f64, /** the way it looks, degrees */ a: f64 }

struct B<'a> {
    m: &'a mut Mesh, info: Info, ways: Vec<(u8, V2)>, lot: Lot,
    x0: f64, y0: f64, x1: f64, y1: f64,
    /// floors with walls, floors of the base, the first floor of the storey under the eaves, floors in the roof
    nw: usize, nb: usize, fa: usize, mf: usize,
    /// the straight walls: ground, base and the storey under the eaves; and the shaft between them
    low: Vec<Side>, up: Vec<(Side, usize, usize)>,
    ring: Vec<V2>, roof: Vec<Mass>, niches: Vec<Niche>, turrets: Vec<Turret>,
    /// chimneys: over which straight wall, where along it, half its length
    stacks: Vec<(usize, f64, f64)>,
    seed: f64, mode: usize, bend: f64,
    /// 0 for a middling house, up to 3 for a very big one: the more windows, the plainer
    big: usize,
    /// what the present piece is worth: 0 every moulding, 1 the plain kind, 2 windows laid flat
    plain: u8,
    /// how far the main cornice stands out
    eave: f64,
}

fn zf(f: usize) -> f64 { if f == 0 { 0.0 } else { GH + (f - 1) as f64 * FL } }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut b = B::plan(m, lot);
    for s in ["Green", "Dome"] { b.m.soft.push(s.into()) }
    b.walls();
    b.belts();
    b.roofs();
    for c in b.niches.clone() { b.niche(c) }
    for t in b.turrets.clone() { b.turret(t) }
    b.ground();
    b.ways.sort_by_key(|w| w.0);
    b.info.doors = b.ways.iter().map(|w| w.1).collect();
    b.info.pave = PAVE;
    b.info.foot = crate::Foot { floors: b.nb as u32, z: zf(b.nb), each: FL };
    b.info
}

/// A line moved outward by o, corners mitred.
fn offset(p: &[V2], closed: bool, o: f64) -> Vec<V2> {
    let n = p.len();
    let out = |i: usize| { let (a, b) = (p[i], p[(i + 1) % n]); let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-9); [(b[1] - a[1]) / l, -(b[0] - a[0]) / l] };
    (0..n).map(|i| {
        let next = if i + 1 < n || closed { out(i) } else { out(i - 1) };
        let prev = if i > 0 { out(i - 1) } else if closed { out(n - 1) } else { next };
        let e = o / (1.0 + prev[0] * next[0] + prev[1] * next[1]).max(0.2);
        [p[i][0] + (prev[0] + next[0]) * e, p[i][1] + (prev[1] + next[1]) * e]
    }).collect()
}
fn rect_of(r: [f64; 4]) -> Vec<V2> { rect(r[0], r[1], r[2], r[3]) }

// ==================================================================== the plan
impl<'a> B<'a> {
    fn plan(m: &'a mut Mesh, lot: Lot) -> B<'a> {
        let (w, d, n) = (lot.w, lot.d, lot.floors.max(3) as usize);
        let small = w.min(d) < 11.5;
        let r = cl(w.min(d) * 0.13, 1.45, 2.6); // of a turret
        let e = if small { 0.75 } else if lot.shape == 1 { (r * 0.43 + 0.08).max(1.0) } else { 1.0 };
        let bk = if small { 0.45 } else { 0.6 };
        // the winter garden stands before the south front
        let es = e + if lot.ground == 3 { cl(d * 0.105, 1.3, 2.6) } else { 0.0 };
        let (x0, y0, x1, y1) = (-w / 2.0 + bk, -d / 2.0 + es, w / 2.0 - e, d / 2.0 - bk);
        // (in shape 3 the pavilion's roof has a storey more than the wings')
        let mf = match n { 3 => 1, 4 => 1 + (lot.shape == 3) as usize, 5..=12 if lot.shape != 3 || n < 8 => 2, _ => 3 };
        let nw = n - mf;
        let nb = if nw <= 4 { 1 } else if nw <= 10 { 2 } else { 3 };
        let seed = w * 1.37 + d * 2.11 + n as f64 * 0.7 + lot.shape as f64;
        let mut t = Dice::at([seed, 1.0, 0.0]);
        let many = 2.0 * (x1 - x0 + y1 - y0) / 2.7 * (nw + 1) as f64; // windows, about
        let mut b = B {
            m, info: Info::default(), ways: vec![], lot, x0, y0, x1, y1, nw, nb, fa: if nw >= nb + 3 { nw - 1 } else { nw }, mf,
            low: vec![], up: vec![], ring: rect(x0, y0, x1, y1), roof: vec![], niches: vec![], turrets: vec![], stacks: vec![],
            seed, bend: t.u(1.6, 2.6), mode: t.n(3), big: (many > 600.0) as usize + (many > 1200.0) as usize + (many > 2200.0) as usize, plain: 0, eave: if small { 0.55 } else { 0.76 },
        };
        match lot.shape { 1 => b.with_turrets(r), 2 => b.with_niches(), _ => b.with_pavilion() }
        b
    }
    /// The bays of a stretch: symmetrical, whole, about 2.5 m wide, a stack of bay windows wider. A long one falls into an odd
    /// number of parts between quoined strips: its ends, its middle and every other part have the bay windows and a tall dormer.
    fn lay(&self, l: f64, cl0: f64, cr0: f64, rank: Rank) -> (Vec<Bay>, Vec<(f64, f64, bool)>) {
        let (mut bays, mut strips) = (vec![], vec![]);
        let (net, gap) = (l - cl0 - cr0, 1.0);
        let k = if net < 19.0 { 1 } else if net < 34.0 { 3 } else { 1 + 4 * cl(((net / 9.5 - 1.0) / 4.0).round(), 1.0, 6.0) as usize };
        let run = net - gap * (k - 1) as f64;
        if cl0 > 0.0 { strips.push((0.0, cl0, true)) }
        let mut u = cl0;
        for i in 0..k {
            let mark = if k < 5 { 2 * i + 1 == k } else { i % 2 == 0 };
            let len = run * if k != 3 { 1.0 / k as f64 } else if mark { 0.38 } else { 0.31 };
            let pat = self.pattern(len, rank, if k < 5 { "" } else if mark { "B" } else { "W" });
            let wide = |c: char| if c == 'B' { 1.35 } else { 1.0 };
            let (n, unit) = (pat.len(), len / pat.chars().map(wide).sum::<f64>());
            for (j, c) in pat.chars().enumerate() {
                let v = u + unit * wide(c);
                bays.push(Bay { u0: u, u1: v, k: if c == 'B' { Kind::B } else { Kind::W }, s: j.min(n - 1 - j), tall: mark && 2 * j + 1 == n && (n > 2 || k > 1) });
                u = v;
            }
            if i + 1 < k { strips.push((u, u + gap, true)); u += gap }
        }
        if cr0 > 0.0 { strips.push((l - cr0, l, true)) }
        (bays, strips)
    }
    /// The bays of one part, with bay windows ("B"), without ("W") or as it comes out best.
    fn pattern(&self, len: f64, rank: Rank, of: &str) -> &'static str {
        let street = rank == Rank::Street;
        let all: &[&str] = match of { _ if !street => &["W", "WW", "WWW", "WWWW", "WWWWW", "WWWWWW", "WWWWWWW"], "B" => &["B", "WBW", "BWB", "WBWBW", "WWBWW", "BWBWB"], "W" => &["W", "WW", "WWW", "WWWW", "WWWWW"], _ => &["B", "WW", "WBW", "BWB", "WBWBW", "WWBWW", "BWWB", "WBWWBW", "WWWW", "BWBWB", "WWBWBWW"] };
        let mut t = Dice::at([self.seed, len, 2.0]);
        let mut best = (f64::MAX, "W");
        for p in all {
            let nb = p.matches('B').count() as f64;
            let u = len / (p.len() as f64 + 0.35 * nb);
            if u < if nb > 0.0 { 2.0 } else { 1.7 } { continue }
            let s = (u - if street { 2.5 } else { 2.9 }).abs() + t.u(0.0, 0.45) + if nb == 0.0 && street { 0.6 } else { 0.0 };
            if s < best.0 { best = (s, p) }
        }
        best.1
    }
    /// A stretch from a to b; `ends`: whether a corner with quoins stands at either.
    fn side(&self, a: V2, b: V2, ends: (bool, bool), rank: Rank, roof: usize) -> Side {
        let (w, l) = Wall::of(a, b);
        let c = if l < 4.2 { cl(l * 0.14, 0.2, CP) } else { CP };
        let (mut bays, mut strips) = self.lay(l, if ends.0 { c } else { c * 0.6 }, if ends.1 { c } else { c * 0.6 }, rank);
        if l < 1.75 { bays.clear(); strips = vec![(0.0, l, false)] }
        let n = strips.len();
        strips[0].2 &= ends.0;
        strips[n - 1].2 &= ends.1;
        Side { w, l, bays, strips, rank, roof }
    }
    fn put(&mut self, s: Side) { self.up.push((s.clone(), self.nb, self.fa)); self.low.push(s) }
    fn mansard(&self, r: [f64; 4], mf: usize) -> Mass {
        Mass { r, h: [4.3, 6.3, 9.0][mf - 1], mf, lean: cl((r[2] - r[0]).min(r[3] - r[1]) * 0.11, 0.9, 1.65), bend: self.bend, shut: [true; 4], run: 0.0 }
    }
    fn rank(o: V2) -> Rank { if o[1] < -0.5 || o[0] > 0.5 { Rank::Street } else { Rank::Back } }
    /// Shape 1: a round turret with a dome at the corners.
    fn with_turrets(&mut self, r: f64) {
        let (x0, y0, x1, y1) = (self.x0, self.y0, self.x1, self.y1);
        let (w, d) = (x1 - x0, y1 - y0);
        let has = [w >= 11.0, true, d >= 11.0, w >= 19.0 && d >= 19.0]; // south west, south east, north east, north west
        let c = self.ring.clone();
        for (i, k) in [[1.0, 1.0], [-1.0, 1.0], [-1.0, -1.0], [1.0, -1.0]].iter().enumerate() {
            if has[i] { self.turrets.push(Turret { c: [c[i][0] + k[0] * r * TIN, c[i][1] + k[1] * r * TIN], r, a: [225.0, 315.0, 45.0, 135.0][i] }) }
        }
        let cut = r * (TIN + (1.0 - TIN * TIN).sqrt());
        for i in 0..4 {
            let j = (i + 1) % 4;
            let (wa, l) = Wall::of(c[i], c[j]);
            let s = self.side(wa.p(if has[i] { cut } else { 0.0 }, 0.0), wa.p(l - if has[j] { cut } else { 0.0 }, 0.0), (!has[i], !has[j]), B::rank(wa.o), 0);
            self.put(s);
        }
        self.roof.push(self.mansard([x0, y0, x1, y1], self.mf));
        self.info.area = w * d * (self.nw as f64 + 0.82 * self.mf as f64);
    }
    /// Shape 2: tall arched niches in the street fronts, never more than a quarter of one; the base runs on below them, the
    /// storey under the eaves and the roof run on over them.
    fn with_niches(&mut self) {
        let (r, c) = ([self.x0, self.y0, self.x1, self.y1], self.ring.clone());
        for i in 0..4 {
            let (a, b) = (c[i], c[(i + 1) % 4]);
            let (w, l) = Wall::of(a, b);
            let rank = B::rank(w.o);
            let k = if rank == Rank::Back || self.fa < self.nb + 2 || l < 9.0 { 0 } else { (l / 24.0).round().max(1.0) as usize };
            if k == 0 { let s = self.side(a, b, (true, true), rank, 0); self.put(s); continue }
            let cw = cl(l * 0.22 / k as f64, 2.0, 5.0);
            let (pw, dp) = ((l - cw * k as f64) / (k + 1) as f64, 2.3);
            let mut low = Side { w, l, bays: vec![], strips: vec![], rank, roof: 0 };
            for j in 0..=k {
                let s = j as f64 * (pw + cw);
                let q = self.side(w.p(s, 0.0), w.p(s + pw, 0.0), (true, true), rank, 0);
                low.bays.extend(q.bays.iter().map(|b| Bay { u0: b.u0 + s, u1: b.u1 + s, tall: false, ..*b }));
                low.strips.extend(q.strips.iter().map(|b| (b.0 + s, b.1 + s, b.2)));
                self.up.push((q, self.nb, self.fa));
                if j == k { break }
                let e = s + pw;
                let n = if cw > 4.2 { 3 } else { 1 };
                for i in 0..n { low.bays.push(Bay { u0: e + cw * i as f64 / n as f64, u1: e + cw * (i + 1) as f64 / n as f64, k: Kind::W, s: 0, tall: 2 * i + 1 == n }) }
                // its two flanks, and its back: a stack of bay windows if there is room, a window under the vault
                for (a, b) in [((e, 0.0), (e, -dp)), ((e + cw, -dp), (e + cw, 0.0))] { let w = Wall::of(w.p(a.0, a.1), w.p(b.0, b.1)).0; self.up.push((Side { w, l: dp, bays: vec![Bay { u0: 0.35, u1: dp - 0.35, k: Kind::W, s: 0, tall: false }], strips: vec![], rank: Rank::Niche, roof: 0 }, self.nb, self.fa)) }
                let bw = Wall::of(w.p(e, -dp), w.p(e + cw, -dp)).0;
                let h = (cw / 2.0 - 0.2).min(1.9);
                let back = |k: Kind| Side { w: bw, l: cw, bays: vec![Bay { u0: cw / 2.0 - h, u1: cw / 2.0 + h, k, s: 0, tall: false }], strips: vec![], rank: Rank::Niche, roof: 0 };
                let f = if cw > 3.8 && self.fa > self.nb + 2 { self.fa - 1 } else { self.nb };
                if f > self.nb { self.up.push((back(Kind::B), self.nb, f)) }
                self.up.push((back(Kind::W), f, self.fa));
                self.niches.push(Niche { m: Wall { a: w.p(e, 0.0), ..w }, w: cw, d: dp });
            }
            self.low.push(low);
        }
        self.roof.push(self.mansard(r, self.mf));
        let open: f64 = self.niches.iter().map(|c| c.w * c.d).sum();
        self.info.area = (r[2] - r[0]) * (r[3] - r[1]) * (self.nw as f64 + 0.82 * self.mf as f64) - open * (self.fa - self.nb) as f64;
    }
    /// Shape 3: one block under one cornice. The middle of its longer street front stands a little forward and carries a
    /// higher roof. A short block has the high roof all over.
    fn with_pavilion(&mut self) {
        let (x0, y0, x1, y1) = (self.x0, self.y0, self.x1, self.y1);
        let (w, d) = (x1 - x0, y1 - y0);
        let deep = d >= w * 0.92;
        let (l, c) = if deep { (d, w) } else { (w, d) };
        let ml = if l < 13.5 { l } else { cl(l * 0.38, 5.4, 17.0).max(l * 0.27) };
        let (a, b) = ((l - ml) / 2.0, (l + ml) / 2.0);
        let j = if a == 0.0 { 0.0 } else if c < 9.0 { 0.25 } else if c < 13.0 { 0.5 } else { 0.85 }; // the wings stand back by this
        // s along that front, t back from it
        let p = |s: f64, t: f64| if deep { [x1 - t, y0 + s] } else { [x0 + s, y0 + t] };
        let area = |p: V2, q: V2| [p[0].min(q[0]), p[1].min(q[1]), p[0].max(q[0]), p[1].max(q[1])];
        self.ring = if a == 0.0 { vec![p(0.0, 0.0), p(l, 0.0), p(l, c), p(0.0, c)] } else { vec![p(0.0, j), p(a, j), p(a, 0.0), p(b, 0.0), p(b, j), p(l, j), p(l, c), p(b, c), p(a, c), p(0.0, c)] };
        let n = self.ring.len();
        for i in 0..n {
            let (q, r) = (self.ring[i], self.ring[(i + 1) % n]);
            let s = if deep { (q[1] + r[1]) / 2.0 - y0 } else { (q[0] + r[0]) / 2.0 - x0 };
            let s = self.side(q, r, (true, true), B::rank(Wall::of(q, r).0.o), if s < a - 0.01 { 1 } else if s > b + 0.01 { 2 } else { 0 });
            self.put(s);
        }
        let wide = ml.min(c);
        let mut high = self.mansard(area(p(a, 0.0), p(b, c)), self.mf);
        high.h += cl(wide * 0.14, 0.8, 1.8);
        high.lean = cl(wide * 0.2, 0.9, 2.4);
        let mw = (self.mf - 1).max(1);
        let mut wings = vec![];
        if a > 0.0 { for (q, r, side) in [(p(0.0, j), p(a, c), if deep { 2 } else { 1 }), (p(b, j), p(l, c), if deep { 0 } else { 3 })] {
            let mut k = self.mansard(area(q, r), mw);
            k.lean = self.mansard([x0, y0, x1, y1], mw).lean;
            k.shut[side] = false;
            k.run = high.ins(k.h) + 0.5;
            wings.push(k);
        } }
        self.roof.push(high);
        self.roof.extend(wings);
        self.info.area = w * d * self.nw as f64 + ml * c * 0.75 * self.mf as f64 + (l - ml) * (c - j) * 0.8 * mw as f64;
    }
}

// ==================================================================== pieces
impl B<'_> {
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, w.at((u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [w.d[0], w.d[1], 0.0], [-w.o[0], -w.o[1], 0.0], Z, u1 - u0, o1 - o0, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn q(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        if u1 - u0 < 1e-3 || z1 - z0 < 1e-3 { return }
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [0.0; 2])
    }
    /// Only the named faces of a box, whatever its size: front, left, right, top, bottom.
    #[allow(clippy::too_many_arguments)]
    fn skin(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, faces: &str) {
        for f in faces.chars() {
            match f {
                'f' => self.q(w, mat, u0, u1, o1, z0, z1),
                'l' => self.m.quad(mat, w.at(u0, o0, z0), w.at(u0, o1, z0), w.at(u0, o1, z1), w.at(u0, o0, z1)),
                'r' => self.m.quad(mat, w.at(u1, o1, z0), w.at(u1, o0, z0), w.at(u1, o0, z1), w.at(u1, o1, z1)),
                't' => self.m.quad(mat, w.at(u0, o1, z1), w.at(u1, o1, z1), w.at(u1, o0, z1), w.at(u0, o0, z1)),
                _ => self.m.quad(mat, w.at(u0, o0, z0), w.at(u1, o0, z0), w.at(u1, o1, z0), w.at(u0, o1, z0)),
            }
        }
    }
    /// glass whose measures keep the game's own floor line and mullions under ours
    #[allow(clippy::too_many_arguments)]
    fn gl(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[0.1, 0.8], [1.4, 0.8], [1.4, 3.5], [0.1, 3.5]], [1.5, 99.0])
    }
    fn glp(&mut self, mat: &str, p: &[V3]) { let uv: Vec<V2> = p.iter().enumerate().map(|(i, _)| [0.2 + (i % 3) as f64 * 0.4, 0.9 + (i % 4) as f64 * 0.6]).collect(); self.m.poly_uv(mat, p, &uv, [1.5, 99.0]) }
    /// the side faces of an opening, from `o` in front of the wall to `dp` behind it
    #[allow(clippy::too_many_arguments)]
    fn jamb(&mut self, w: &Wall, mat: &str, a: f64, b: f64, o: f64, dp: f64, z0: f64, z1: f64) {
        let p = |u: f64, o: f64, z: f64| w.at(u, o, z);
        self.m.quad(mat, p(a, o, z0), p(a, -dp, z0), p(a, -dp, z1), p(a, o, z1));
        self.m.quad(mat, p(b, -dp, z0), p(b, o, z0), p(b, o, z1), p(b, -dp, z1));
    }
    /// A moulding along a line: `prof` runs (out, height) from its foot up and back to the wall; `lid` is what it wears on top.
    fn mould(&mut self, mat: &str, lid: &str, path: &[V2], closed: bool, prof: &[V2]) {
        let n = path.len();
        let rings: Vec<Vec<V2>> = prof.iter().map(|p| offset(path, closed, p[0])).collect();
        for (i, w) in rings.windows(2).enumerate() {
            let (za, zb) = (prof[i][1], prof[i + 1][1]);
            for a in 0..if closed { n } else { n - 1 } {
                let b = (a + 1) % n;
                let l = (path[b][0] - path[a][0]).hypot(path[b][1] - path[a][1]);
                self.m.quad_uv(if i + 2 == prof.len() { lid } else { mat }, at(w[0][a], za), at(w[0][b], za), at(w[1][b], zb), at(w[1][a], zb), [[0.0, za], [l, za], [l, zb], [0.0, zb]], [0.0; 2]);
            }
        }
    }
    fn revolve(&mut self, mat: &str, c: V2, prof: &[V2], n: usize, turn: f64) {
        for w in prof.windows(2) {
            let r = |q: V2, i: usize| { let a = 2.0 * PI * (i as f64 + turn) / n as f64; [c[0] + a.cos() * q[0], c[1] + a.sin() * q[0], q[1]] };
            for i in 0..n {
                if w[1][0] < 1e-3 { self.m.poly(mat, &[r(w[0], i), r(w[0], i + 1), r(w[1], i)]) }
                else if w[0][0] < 1e-3 { self.m.poly(mat, &[r(w[0], i), r(w[1], i + 1), r(w[1], i)]) }
                else { self.m.quad(mat, r(w[0], i), r(w[0], i + 1), r(w[1], i + 1), r(w[1], i)) }
            }
        }
    }
    /// a square bar from p to q
    fn bar(&mut self, mat: &str, p: V3, q: V3, t: f64) {
        let d = sub(q, p);
        let l = dot(d, d).sqrt();
        if l < 1e-3 { return }
        let z = norm(d);
        let x = norm(if z[2].abs() > 0.95 { [1.0, 0.0, 0.0] } else { cross([0.0, 0.0, 1.0], z) });
        self.m.obox(mat, p, x, cross(z, x), z, t, t, l, "bt");
    }
    fn flat(&mut self, mat: &str, r: [f64; 4], z: f64) { self.m.quad_uv(mat, [r[0], r[1], z], [r[2], r[1], z], [r[2], r[3], z], [r[0], r[3], z], [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], [0.0; 2]) }
    /// a clipped ball of leaves: rings (share of r, share of h)
    fn leaves(&mut self, c: V3, r: f64, h: f64, rings: &[V2]) {
        let (n, mut t, near) = (self.m.pick(7, 5, 4), Dice::at(c), self.m.near());
        let rings: Vec<V2> = if near { rings.to_vec() } else { vec![rings[0], rings[rings.len() / 2], rings[rings.len() - 1]] };
        let ring: Vec<Vec<V3>> = rings.iter().map(|q| (0..n).map(|i| {
            let (a, f) = (2.0 * PI * i as f64 / n as f64, r * q[0] * if near { 1.0 } else { 1.08 } * t.u(0.94, 1.06));
            [c[0] + a.cos() * f, c[1] + a.sin() * f, c[2] + h * q[1]]
        }).collect()).collect();
        for p in ring.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad("Green", p[0][i], p[0][j], p[1][j], p[1][i]) } }
        self.m.poly("Green", &ring[ring.len() - 1]);
        if near { let r: Vec<V3> = ring[0].iter().rev().copied().collect(); self.m.poly("Green", &r) }
    }
    /// what a piece of wall at height z is worth: the most where people stand before it
    fn worth(&self, rank: Rank, z: f64) -> u8 {
        if !self.m.near() { return 2 }
        match (rank, self.big) { (Rank::Street, 0 | 1) => (z > 13.0) as u8, (Rank::Street, 2) => 1 + (z > 24.0) as u8, (Rank::Street, _) => 1 + (z > 13.0) as u8, (Rank::Niche, b) => 1 + (b > 1) as u8, (Rank::Back, b) => 1 + (b > 0 || z > 13.0) as u8 }
    }
    /// a stone rail between two points of a wall frame
    fn balustrade(&mut self, w: &Wall, u0: f64, u1: f64, o: f64, z: f64) {
        let h = 0.95;
        if !self.m.near() { return self.skin(w, "Trim", u0, u1, o - 0.11, o + 0.11, z, z + h, self.m.pick("", "ft", "f")) }
        self.bx(w, "Trim", u0, u1, o - 0.13, o + 0.13, z, z + 0.16, "bk");
        self.bx(w, "Trim", u0, u1, o - 0.15, o + 0.15, z + h - 0.16, z + h, "k");
        for (a, b) in [(u0, u0 + 0.3), (u1 - 0.3, u1)] { self.bx(w, "Trim", a, b, o - 0.125, o + 0.125, z + 0.16, z + h - 0.16, "btk") }
        let n = ((u1 - u0 - 0.6) / if self.plain == 0 { 0.34 } else { 0.48 }).floor().max(0.0) as usize;
        for j in 0..n { let u = u0 + 0.3 + (u1 - u0 - 0.6) * (j as f64 + 0.5) / n as f64; self.bx(w, "Trim", u - 0.08, u + 0.08, o - 0.07, o + 0.07, z + 0.16, z + h - 0.16, "btk") }
    }
    /// An iron rail along a line of points, looking outward on its right hand. From afar one face in the colour of bars and gaps.
    fn iron(&mut self, path: &[V2], z: f64, h: f64) {
        for p in path.windows(2) {
            let (w, l) = Wall::of(p[0], p[1]);
            if !self.m.near() { self.q(&w, "Veil", 0.0, l, 0.0, z, z + h); continue }
            self.skin(&w, "Iron", -0.02, l + 0.02, -0.04, 0.04, z + h - 0.08, z + h, if self.plain == 0 { "ft" } else { "f" });
            self.q(&w, "Iron", 0.0, l, 0.02, z + 0.04, z + 0.11);
            let (gap, e) = [(0.27, 0.032), (0.42, 0.045), (0.62, 0.055)][self.plain as usize];
            let n = (l / gap).round().max(1.0) as usize;
            for i in 0..n { let u = l * (i as f64 + 0.5) / n as f64; self.q(&w, "Iron", u - e, u + e, 0.0, z + 0.11, z + h - 0.08) }
            // (the ornament only where somebody can come near it)
            if self.plain == 0 { self.q(&w, "Iron", 0.0, l, 0.012, z + h * 0.62, z + h * 0.62 + 0.05); let k = (l / 0.5).round().max(1.0) as usize; for i in 0..k { let u = l * (i as f64 + 0.5) / k as f64; self.q(&w, "Iron", u - 0.14, u + 0.14, 0.012, z + h * 0.34, z + h * 0.34 + 0.06) } }
        }
    }
    fn disc(&mut self, w: &Wall, u: f64, o: f64, z: f64, r: f64, n: usize, mat: &str) {
        let p: Vec<V3> = (0..n).map(|i| { let a = 2.0 * PI * (i as f64 + 0.5) / n as f64; w.at(u + a.cos() * r, o, z + a.sin() * r) }).collect();
        if mat == "Glass" { self.glp(mat, &p) } else { self.m.poly(mat, &p) }
    }
}

// ==================================================================== walls
/// how a window is dressed
#[derive(Clone, Copy, PartialEq)]
enum Dress { Bare, Plain, Noble, Attic, Base }

impl B<'_> {
    /// (a high wall gets its balconies in rows, three storeys apart: a rhythm, not a net)
    fn balcony(&self, b: &Bay, f: usize, top: usize) -> bool {
        let n = top - self.nb;
        match self.mode { 0 if n <= 6 => b.s == 0, 0 | 1 => (f - self.nb) % if n <= 6 { 2 } else { 3 } == 0, _ => f == self.nb || f + 1 == top }
    }
    fn walls(&mut self) {
        for s in self.low.clone() { self.stretch(&s, 1, self.nb, "Base"); self.stretch(&s, self.fa, self.nw, "Base") }
        for (s, f0, f1) in self.up.clone() { self.stretch(&s, f0, f1, "Wall") }
    }
    fn stretch(&mut self, s: &Side, f0: usize, f1: usize, mat: &str) {
        if f1 <= f0 { return }
        let (w, z0, z1, street) = (s.w, zf(f0), zf(f1), s.rank == Rank::Street);
        let (base, attic) = (f0 < self.nb, mat == "Base" && f0 >= self.nb);
        self.plain = self.worth(s.rank, z0);
        let flat = self.plain == 2; // (one face behind all its windows)
        if flat { self.q(&w, mat, 0.0, s.l, 0.0, z0, z1) }
        for (a, b, quoins) in s.strips.clone() { if quoins && !base { self.quoins(&w, a, b, z0, z1, attic, a < 0.01, b > s.l - 0.01) } }
        // the wall between two columns of windows is one piece
        let piece = |s: &mut Self, a: f64, b: f64| if !flat { s.q(&w, mat, a, b, 0.0, z0, z1); if base && street { s.joints(&w, a, b, z0 + 0.2, z1 - 0.3) } };
        let mut u = 0.0;
        let mut far: Vec<V2> = vec![];
        let paint = if !street { "WinBack" } else if w.o[0] > 0.9 { "WinSide" } else { "WinFar" };
        for b in &s.bays {
            let c = b.mid();
            if b.k == Kind::B && mat == "Wall" { self.patches(&w, paint, &std::mem::take(&mut far), f0, f1); self.plain = self.worth(s.rank, z0); self.oriel(&w, b, f0, f1); continue }
            let hw = if b.k == Kind::B { cl(b.w() * 0.31, 0.8, 1.25) } else { b.half() };
            if self.m.l == 2 { // each window is a patch in the colour of its glass and its stone
                if mat == "Base" { self.q(&w, "WinFar2", c - hw - 0.22, c + hw + 0.22, 0.05, z0 + 0.6, z1 - if attic { 0.62 } else { 0.35 }); continue }
                far.push([c - hw - 0.22, c + hw + 0.22]);
                continue;
            }
            piece(self, u, c - hw);
            u = c + hw;
            let mut z = z0;
            for f in f0..f1 {
                let bal = street && mat == "Wall" && self.balcony(b, f, f1);
                let zb = zf(f);
                self.plain = self.worth(s.rank, zb);
                let (a, t) = if s.rank == Rank::Niche && f + 1 == self.fa { (zb + if s.l < 2.4 { 9.0 } else { 0.16 }, zb + 2.35) } else { (zb + if bal { 0.16 } else if attic { 0.95 } else { 0.8 }, zb + if attic { 2.55 } else { 2.85 }) };
                if a > t { continue } // (the vault cuts the flanks of a niche)
                if self.plain < 2 { self.q(&w, mat, c - hw, c + hw, 0.0, z, a) }
                let d = if !street { Dress::Bare } else if attic { Dress::Attic } else if base { Dress::Base } else if f == f0 && f1 - f0 > 2 { Dress::Noble } else { Dress::Plain };
                self.window(&w, c, hw, a, t, d, mat);
                if bal { self.small_balcony(&w, c, hw + 0.42, zb + 0.12, 0.62) }
                if self.plain < 2 { z = t }
            }
            if !flat { self.q(&w, mat, c - hw, c + hw, 0.0, z, z1) }
        }
        piece(self, u, s.l);
        self.patches(&w, paint, &far, f0, f1);
    }
    /// The windows of some floors from afar, `at` along the wall, each a patch of its own; or where that is less to draw, one sheet
    /// of them behind the piers and the bands of the wall.
    fn patches(&mut self, w: &Wall, paint: &str, at: &[V2], f0: usize, f1: usize) {
        let (n, m) = (at.len(), f1 - f0);
        let z = |f: usize| [zf(f) + 0.65, zf(f) + 3.15];
        if n * m <= n + m { for u in at { for f in f0..f1 { self.q(w, paint, u[0], u[1], 0.05, z(f)[0], z(f)[1]) } } return }
        let (a, b, lo, hi) = (at[0][0], at[n - 1][1], z(f0)[0], z(f1 - 1)[1]);
        self.q(w, paint, a, b, 0.05, lo, hi);
        for p in at.windows(2) { self.q(w, "Wall", p[0][1], p[1][0], 0.10, lo, hi) }
        for f in f0 + 1..f1 { self.q(w, "Wall", a, b, 0.10, z(f - 1)[1], z(f)[0]) }
    }
    /// What fills an opening and what frames it.
    #[allow(clippy::too_many_arguments)]
    fn window(&mut self, w: &Wall, c: f64, hw: f64, z0: f64, z1: f64, d: Dress, mat: &str) {
        let (a, b, rich) = (c - hw, c + hw, self.plain == 0);
        // how far its stone reaches beside it, over it, and out of the wall
        let (j, h, p) = match d { Dress::Bare | Dress::Plain => (0.0, 0.28, 0.03), Dress::Base => (0.0, 0.34, 0.08), _ => (0.2, 0.34, 0.09) };
        if self.plain == 2 { let h = if d == Dress::Bare && !self.m.near() { 0.0 } else { h }; return self.laid_flat(w, a, b, z0, z1, j, h) }
        // (its sides and frame run on over its head behind the wall: nobody who looks up from the street misses the underside)
        if j > 0.0 { self.jamb(w, "Trim", a, b, p, REC, z0, z1 + h) } else { self.jamb(w, mat, a, b, 0.0, REC, z0, z1 + 0.75) }
        self.sash(w, a, b, -REC, z0, z1, 0.75);
        self.skin(w, "Trim", a - 0.16, b + 0.16, -REC, 0.13, z0 - 0.15, z0, if rich { "ftlr" } else { "ft" });
        if j > 0.0 { self.skin(w, "Trim", a - j, a, 0.0, p, z0, z1, if rich { "fl" } else { "f" }); self.skin(w, "Trim", b, b + j, 0.0, p, z0, z1, if rich { "fr" } else { "f" }) }
        self.skin(w, "Trim", a - j - 0.06, b + j + 0.06, 0.0, p + 0.03, z1, z1 + h, if rich { "ftlr" } else { "ft" });
        if !rich { return }
        self.skin(w, "Trim", a, b, -REC, p + 0.03, z1, z1, "b");
        if d != Dress::Plain { self.skin(w, "Trim", c - 0.13, c + 0.13, 0.0, p + 0.12, z1 - 0.05, z1 + h + 0.08, "flrt") }
        if d == Dress::Noble { // a hood on two brackets
            let (l, r, z) = (a - j - 0.2, b + j + 0.2, z1 + h);
            self.bx(w, "Trim", l, r, 0.0, 0.42, z, z + 0.16, "k");
            for u in [a - j / 2.0, b + j / 2.0] { self.bx(w, "Trim", u - 0.1, u + 0.1, 0.0, 0.32, z1 + 0.02, z, "kt") }
            let g = |o: f64| [w.at(l + 0.1, o, z + 0.16), w.at(r - 0.1, o, z + 0.16), w.at(c, o, z + 0.52)];
            let (f, k) = (g(0.3), g(0.0));
            self.m.poly("Trim", &f);
            self.m.quad("Trim", f[2], f[1], k[1], k[2]);
            self.m.quad("Trim", f[0], f[2], k[2], k[0]);
        }
    }
    /// A window laid flat on its wall: from further off, and high up or at the back of a big house, nobody sees how deep it
    /// sits. From above one looks on its sill and under its head, so for the middle distance the sill is broad.
    #[allow(clippy::too_many_arguments)]
    fn laid_flat(&mut self, w: &Wall, a: f64, b: f64, z0: f64, z1: f64, j: f64, h: f64) {
        let (e, o, s) = if self.m.near() { (j.max(0.04), 0.01, 0.15) } else { (j + 0.05, 0.03, 0.3) };
        self.q(w, "Trim", a - e, b + e, o, z0 - s, z1 + h);
        self.pane(w, a, b, z0, z1);
    }
    /// glass laid on stone, its blind half drawn now and then
    fn pane(&mut self, w: &Wall, a: f64, b: f64, z0: f64, z1: f64) {
        let near = self.m.near();
        let mut t = Dice::at([w.at(a, 0.0, 0.0)[0], w.at(a, 0.0, 0.0)[1], z0]);
        let k = if t.f() < 0.42 { (z1 - z0) * t.u(0.14, 0.42) } else { 0.0 };
        let (e, o, s, k) = if near { (0.09, 0.03, z0 + 0.1, z1 - k.max(0.09)) } else { (0.13, 0.06, z0 + 0.46, z1 + 0.4 - k.max(0.49)) };
        self.gl(w, "Glass", a + e, b - e, o, s, k);
        if k < z1 - 0.12 { self.q(w, "Blind", a + e, b - e, o, k, z1 - 0.09) }
        if near { let z = z0 + (z1 - z0) * 0.56; self.q(w, "Sash", a + e, b - e, o + 0.015, z - 0.05, z + 0.05) }
    }
    /// Glass in its frame, `o` out of the wall: the frame is one face behind it, that runs on by `over`; the bars lie before it.
    #[allow(clippy::too_many_arguments)]
    fn sash(&mut self, w: &Wall, a: f64, b: f64, o: f64, z0: f64, z1: f64, over: f64) {
        let (e, h) = (0.08, z1 - z0);
        self.q(w, "Sash", a, b, o, z0, z1 + over);
        let mut t = Dice::at([w.at(a, 0.0, 0.0)[0], w.at(a, 0.0, 0.0)[1], z0]);
        let k = if t.f() < 0.42 { h * t.u(0.14, 0.42) } else { e };
        self.gl(w, "Glass", a + e, b - e, o + 0.015, z0 + 0.1, z1 - k);
        if k > e { self.q(w, "Blind", a + e, b - e, o + 0.015, z1 - k, z1 - e) }
        let (z, n) = (z0 + h * 0.56, ((b - a) / 0.95).round().max(1.0) as usize);
        self.q(w, "Sash", a + e, b - e, o + 0.04, z - 0.045, z + 0.045);
        for i in 1..n { let u = a + (b - a) * i as f64 / n as f64; self.q(w, "Sash", u - 0.04, u + 0.04, o + 0.035, z0 + 0.1, z1 - e) }
    }
    fn small_balcony(&mut self, w: &Wall, c: f64, h: f64, z: f64, dp: f64) {
        self.skin(w, "Trim", c - h, c + h, 0.0, dp, z - 0.2, z, if z < 24.0 && self.m.near() { "ftlrb" } else { "ftlr" });
        if self.plain == 0 { for u in [c - h + 0.28, c + h - 0.28] { self.bx(w, "Trim", u - 0.09, u + 0.09, 0.0, dp - 0.18, z - 0.52, z - 0.2, "kt") } }
        let i = 0.06;
        let p = [w.p(c - h + i, 0.0), w.p(c - h + i, dp - i), w.p(c + h - i, dp - i), w.p(c + h - i, 0.0)];
        if self.m.mid() { self.iron(if self.m.near() { &p } else { &p[1..3] }, z, 0.92) }
    }
    /// Blocks at a corner of the house (`l`, `r`: at which end) or beside a break, in the wall's own stone or brick: a flat
    /// pier, and every other course a longer block. The storey under the eaves has a plain pilaster instead.
    #[allow(clippy::too_many_arguments)]
    fn quoins(&mut self, w: &Wall, a: f64, b: f64, z0: f64, z1: f64, attic: bool, l: bool, r: bool) {
        let k = (b - a) * if self.plain == 2 || attic { 0.18 } else { 0.32 };
        let (u, v) = (if l { a - 0.06 } else { a + k }, if r { b + 0.06 } else { b - k });
        let ends = if l && r { "f" } else if l { "fr" } else if r { "fl" } else { "flr" };
        if attic { if self.m.near() { self.skin(w, "Trim", u, v, 0.0, 0.08, z0 + 0.16, z1 - 0.6, ends) } return }
        if self.plain == 2 { if self.m.mid() { self.q(w, "Wall", u, v, 0.05, z0, z1) } return }
        self.skin(w, "Wall", u, v, 0.0, 0.06, z0, z1, ends);
        let (n, p) = (((z1 - z0) / (FL / 2.0)).round().max(1.0) as usize, 0.1);
        let (u, v) = (if l { a - p } else { a }, if r { b + p } else { b });
        for i in 0..n {
            let z = z0 + (z1 - z0) * (i as f64 + 0.25) / n as f64;
            // (at the corner with a back wall its outer end shows as well)
            let ends = match (l, r) { (true, _) if w.d[0] > 0.9 => "ftl", (_, true) if w.d[0] < 0.1 => "ftr", _ if z > 13.0 => "ft", (true, _) => "ftr", (_, true) => "ftl", _ => "ftlr" };
            self.skin(w, "Wall", u, v, 0.0, p, z, z + (z1 - z0) / n as f64 * 0.5, ends);
        }
    }
    /// A stack of bay windows in the stone or brick of the wall, from floor f0 up to f1.
    fn oriel(&mut self, w: &Wall, b: &Bay, f0: usize, f1: usize) {
        let (c, h) = (b.mid(), (b.w() / 2.0 - 0.32).min(1.55));
        let (pr, s) = (0.78, h * 0.42);
        let path: Vec<V2> = [[c - h, 0.0], [c - h + s, pr], [c + h - s, pr], [c + h, 0.0]].iter().map(|p| w.p(p[0], p[1])).collect();
        let (z0, z1, near) = (zf(f0) + 0.18, zf(f1) - 0.12, self.m.near());
        // a flat pier on either side of it
        if self.m.mid() { for (u, v, f) in [(c - h - 0.24, c - h, "fl"), (c + h, c + h + 0.24, "fr")] { self.skin(w, "Wall", u, v, 0.0, 0.1, z0, z1, if near { f } else { "f" }) } }
        for i in 0..3 {
            let (f, l) = Wall::of(path[i], path[i + 1]);
            // (its piers are as wide as those of the wall look)
            let e = (l * 0.2).clamp(0.12, 0.34);
            if self.m.l == 2 {
                self.q(&f, "Wall", 0.0, l, 0.0, z0, z1);
                if i == 1 { for k in f0..f1 { self.q(&f, if w.o[0] > 0.9 { "BaySide" } else { "BayFront" }, e, l - e, 0.05, zf(k) + 0.62, zf(k) + 2.92) } }
                continue;
            }
            let deep = self.plain == 0; // glass a hand behind its frame
            if deep { self.q(&f, "Wall", 0.0, l, 0.0, z0, zf(f0) + 0.72) } else { self.q(&f, "Wall", 0.0, l, 0.0, z0, z1) }
            let n = ((l - 2.0 * e) / 0.95).round().max(1.0) as usize;
            // (the panes of its sides end behind the front one's)
            let (g0, g1) = if !deep { (e, l - e) } else { (if i == 2 { 0.05 } else { 0.0 }, if i == 0 { l - 0.05 } else { l }) };
            for k in f0..f1 {
                let (a, t) = (zf(k) + 0.72, zf(k) + 2.92);
                let mut q = Dice::at(f.at(0.0, 0.0, a));
                let (blind, d) = (if q.f() < 0.35 { q.u(0.3, 0.8) } else { 0.0 }, if deep { -0.07 } else { 0.02 });
                if deep {
                    self.q(&f, "Wall", 0.0, l, 0.0, t, if k + 1 < f1 { zf(k + 1) + 0.72 } else { z1 });
                    self.gl(&f, "Glass", g0, g1, d, a - 0.1, t + 0.1 - blind);
                    for (u, v) in [(0.0, e), (l - e, l)] { self.q(&f, "Wall", u, v, 0.0, a, t) }
                } else { self.gl(&f, "Glass", g0, g1, d, a, t - blind) }
                if blind > 0.0 { let h = if deep { 0.1 } else { 0.0 }; self.q(&f, "Blind", g0, g1, d, t + h - blind, t + h) }
                if !near { continue }
                for j in 1..n { let u = e + (l - 2.0 * e) * j as f64 / n as f64; self.q(&f, "Sash", u - 0.04, u + 0.04, d + 0.05, a, t) }
                if i != 1 { continue }
                self.q(&f, "Sash", e, l - e, d + 0.04, a + 1.55, a + 1.63);
                // a raised panel under the windows
                if deep && k > f0 { self.skin(&f, "Wall", e, l - e, 0.0, 0.05, zf(k) - 0.12, zf(k) + 0.50, "ft") }
            }
        }
        if near { for k in f0..f1 {
            let (a, t) = (zf(k) + 0.72, zf(k) + 2.92);
            if self.plain == 0 && t < 13.0 { self.mould("Trim", "Trim", &path, false, &[[0.1, t + 0.05], [0.1, t + 0.18], [0.0, t + 0.24]]) }
            self.mould("Trim", "Trim", &path, false, &[[0.07, a - 0.14], [0.07, a], [-0.07, a]]);
        } }
        // foot and lid
        if near { let foot: Vec<V3> = path.iter().rev().map(|p| at(*p, z0)).collect(); self.m.poly("Wall", &foot) }
        self.m.poly("Trim", &path.iter().map(|p| at(*p, z1)).collect::<Vec<_>>());
    }
    // ---------------------------------------------------------------- belts and cornices
    /// The lines a moulding follows round the building: whole, or in pieces between the turrets.
    fn runs(&self) -> Vec<(Vec<V2>, bool)> {
        if self.turrets.is_empty() { return vec![(self.ring.clone(), true)] }
        let mut out = vec![];
        let mut cur: Vec<V2> = vec![];
        for k in [1usize, 2, 3, 0] {
            let (s, end) = (&self.low[k], self.ring[(k + 1) % 4]);
            if cur.is_empty() { cur.push(s.w.p(-0.3, 0.0)) }
            if self.turrets.iter().any(|t| (t.c[0] - end[0]).hypot(t.c[1] - end[1]) < t.r) { cur.push(s.w.p(s.l + 0.3, 0.0)); out.push((std::mem::take(&mut cur), false)) } else { cur.push(end) }
        }
        out
    }
    fn arc(t: &Turret, r: f64, from: f64, to: f64, n: usize) -> Vec<V2> { (0..=n).map(|i| { let a = (from + (to - from) * i as f64 / n as f64).to_radians(); [t.c[0] + a.cos() * r, t.c[1] + a.sin() * r] }).collect() }
    fn belts(&mut self) {
        let (nw, nb, fa) = (self.nw, self.nb, self.fa);
        let mut prof = vec![self.belt(zf(nb), 0.46), self.cornice(zf(nw), self.eave)];
        if nb > 1 && self.m.mid() { prof.push(self.belt(GH - 0.06, 0.2)) } // over the ground floor
        if fa < nw { prof.push(self.belt(zf(fa), 0.72)) }
        for (p, c) in self.runs() { for q in &prof { self.mould("Trim", "Trim", &p, c, q) } }
        // brackets under the cornice, consoles and an iron rail at the belt below it
        for s in self.low.clone() {
            if s.l < 1.75 || self.m.l == 2 { continue }
            self.plain = self.worth(s.rank, zf(fa));
            if self.m.near() && self.plain < 2 || s.rank == Rank::Street && self.m.near() {
                let n = (s.l / [0.95, 1.35, 1.8, 2.4][self.big]).round().max(1.0) as usize;
                for i in 0..n { let u = s.l * (i as f64 + 0.5) / n as f64; self.bx(&s.w, "Trim", u - 0.12, u + 0.12, 0.08, self.eave * 0.72, zf(nw) - 0.62, zf(nw) - 0.28, "kt") }
            }
            if s.rank != Rank::Street || fa == nw { continue }
            self.iron(&[s.w.p(0.1, 0.62), s.w.p(s.l - 0.1, 0.62)], zf(fa) + 0.16, 0.8);
            if !self.m.near() { continue }
            let mut at_: Vec<f64> = s.bays.iter().map(|b| b.u0).collect();
            at_.push(s.bays[s.bays.len() - 1].u1);
            for u in at_ { self.bx(&s.w, "Trim", u - 0.14, u + 0.14, 0.0, 0.5, zf(fa) - 0.75, zf(fa) - 0.12, "kt") }
        }
    }
    fn belt(&self, z: f64, o: f64) -> Vec<V2> {
        self.m.pick(vec![[0.0, z - 0.34], [0.08, z - 0.34], [0.1, z - 0.16], [o * 0.75, z - 0.06], [o, z - 0.02], [o, z + 0.12], [-0.02, z + 0.18]], vec![[0.0, z - 0.3], [o, z - 0.04], [o, z + 0.12], [-0.02, z + 0.18]], vec![[0.0, z - 0.26], [o, z + 0.02], [-0.02, z + 0.18]])
    }
    fn cornice(&self, z: f64, o: f64) -> Vec<V2> {
        self.m.pick(vec![[0.0, z - 0.85], [0.1, z - 0.85], [0.1, z - 0.64], [0.06, z - 0.62], [0.06, z - 0.32], [o * 0.82, z - 0.27], [o * 0.86, z - 0.08], [o, z + 0.02], [o, z + 0.12], [-0.3, z + 0.24]],
            vec![[0.0, z - 0.8], [0.1, z - 0.62], [0.1, z - 0.32], [o * 0.84, z - 0.27], [o, z + 0.02], [o, z + 0.12], [-0.3, z + 0.24]], vec![[0.0, z - 0.7], [o * 0.9, z - 0.27], [o, z + 0.12], [-0.3, z + 0.24]])
    }
    /// A niche: a stone rail at its mouth, a vault at its top that carries the storey under the eaves.
    fn niche(&mut self, c: Niche) {
        let (w, z, zt) = (c.m, zf(self.nb) + 0.16, zf(self.fa) - if self.fa == self.nw { 0.6 } else { 0.0 });
        self.plain = self.worth(Rank::Street, z);
        let p = |u: f64, o: f64, z: f64| w.at(u, o, z);
        self.m.quad("Deck", p(0.0, 0.0, z), p(c.w, 0.0, z), p(c.w, -c.d, z), p(0.0, -c.d, z));
        self.balustrade(&w, 0.0, c.w, 0.1, z);
        let (hw, crown) = (c.w / 2.0, zt - 0.62);
        let rise = hw.min(2.5);
        let n = self.m.pick(12, 6, 4);
        let arc = |g: f64| -> Vec<V2> { (0..=n).map(|i| { let a = PI * i as f64 / n as f64; [hw - a.cos() * (hw + g), crown - rise + a.sin() * (rise + g)] }).collect() };
        let (a, b) = (arc(0.0), arc(0.34));
        // the wall over the vault: a corner on either side, a strip above
        for (k, u) in [(0, 0.0), (n / 2, c.w)] {
            let mut f = vec![[u, crown]];
            f.extend(&a[k..=k + n / 2]);
            self.m.poly_uv("Wall", &f.iter().map(|q| p(q[0], 0.0, q[1])).collect::<Vec<_>>(), &f, [0.0; 2]);
        }
        self.q(&w, "Wall", 0.0, c.w, 0.0, crown, zf(self.fa));
        for i in 0..n {
            let (a, b, d, e) = (a[i], a[i + 1], b[i + 1], b[i]);
            self.m.quad("Trim", p(a[0], -c.d, a[1]), p(b[0], -c.d, b[1]), p(b[0], 0.1, b[1]), p(a[0], 0.1, a[1]));
            let (e, d) = ([e[0].max(0.0), e[1]], [d[0].min(c.w), d[1]]); // (the ring is cut off at the piers)
            self.m.quad("Trim", p(a[0], 0.1, a[1]), p(b[0], 0.1, b[1]), p(d[0], 0.1, d[1]), p(e[0], 0.1, e[1]));
            if self.m.near() { self.m.quad("Trim", p(e[0], 0.1, e[1]), p(d[0], 0.1, d[1]), p(d[0], 0.0, d[1]), p(e[0], 0.0, e[1])) }
        }
        if self.m.mid() { self.bx(&w, "Trim", hw - 0.26, hw + 0.26, 0.0, 0.3, crown - 0.1, crown + 0.6, "k") }
    }
}

// ==================================================================== roofs
impl B<'_> {
    fn roofs(&mut self) {
        // chimneys stand on the back walls, each in the place of a dormer
        let mut t = Dice::at([self.seed, 3.0, 0.0]);
        for (i, s) in self.low.iter().enumerate() {
            if s.rank != Rank::Back || s.bays.is_empty() || (self.lot.shape == 3 && s.roof > 0) { continue }
            let n = if self.lot.shape == 3 && s.l > 11.0 { 2 } else { (s.l / 20.0).round().max(1.0) as usize };
            for j in 0..n {
                let u = s.l * (j as f64 + if n == 1 { t.u(0.42, 0.58) } else { 0.55 }) / (n as f64 + if n == 1 { 0.0 } else { 0.1 });
                let (e, hip) = (cl(s.l * 0.085, 0.6, 1.3), self.roof[s.roof].lean);
                let far = |c: f64| (c - u).abs() + if c - e < hip || c + e > s.l - hip { 50.0 } else { 0.0 };
                let c = s.bays.iter().map(|b| b.mid()).fold(-99.0, |a: f64, c| if far(c) < far(a) { c } else { a });
                if self.stacks.last().is_none_or(|q| q.0 != i || (q.1 - c).abs() > 3.0) { self.stacks.push((i, c, e)) }
            }
        }
        for k in self.roof.clone() { self.crown(&k) }
        for (i, u, h) in self.stacks.clone() { let s = self.low[i].clone(); self.chimney(&s, u, h) }
        for (i, s) in self.low.clone().iter().enumerate() {
            if s.l < 1.75 { continue }
            let k = self.roof[s.roof].clone();
            self.plain = self.worth(s.rank, zf(self.nw));
            let tall = |b: &Bay| b.tall && k.mf > 1 && s.rank == Rank::Street;
            let half = |b: &Bay| if tall(b) { cl(b.w() * 0.3, 0.75, 1.15) } else if b.k == Kind::B { cl(b.w() * 0.27, 0.7, 1.05) } else { b.half().min(0.66) };
            let hip = k.ins(k.h * 0.8) + 0.95;
            for b in &s.bays {
                let (c, hw) = (b.mid(), half(b));
                if self.stacks.iter().any(|q| q.0 == i && (q.1 - c).abs() < q.2 + hw + 0.5) { continue }
                // (beside a tall one there may be no room)
                if !tall(b) && s.bays.iter().any(|q| tall(q) && (q.mid() - c).abs() < half(q) + hw + 1.3) { continue }
                self.dormer(&s.w, &k, c, hw, b.k == Kind::B || tall(b), tall(b));
                if tall(b) || k.mf == 1 || c < hip || c > s.l - hip { continue }
                if k.mf == 3 { self.lucarne(&s.w, &k, c) }
                self.oval(&s.w, &k, c, if k.mf == 3 { (k.hb() * 2.0 - 0.15).max(k.h - 2.2) } else { k.hb() + 1.15 });
            }
        }
        // the sides of the pavilion's roof, over the wings'
        if let [k, wing, _] = &self.roof.clone()[..] {
            let p = rect_of(k.r);
            for i in 0..4 {
                let (w, l) = Wall::of(p[i], p[(i + 1) % 4]);
                if (w.o[1].abs() > 0.5) != (wing.shut[1] && wing.shut[3]) || k.h - wing.h < 2.0 { continue }
                let e = k.ins(k.h) + 1.0;
                let n = ((l - 2.0 * e) / 3.4).round().max(1.0) as usize;
                if l > 2.0 * e { for j in 0..n { self.oval(&w, k, e + (l - 2.0 * e) * (j as f64 + 0.5) / n as f64, k.h - 1.25) } }
            }
        }
    }
    /// One roof: slate on a curve, metal on its hips and between its storeys, a curb with cresting round its flat top.
    fn crown(&mut self, k: &Mass) {
        let z0 = zf(self.nw) + 0.2;
        let ring = |t: f64| (k.line(k.h * t).0, z0 + (k.h - 0.2) * t);
        let closed = k.line(0.0).1;
        for t in self.m.pick(vec![0.0, 0.3, 0.55, 0.78, 1.0], vec![0.0, 0.3, 0.6, 1.0], vec![0.0, 0.62, 1.0]).windows(2) {
            let ((a, za), (b, zb)) = (ring(t[0]), ring(t[1]));
            let n = a.len();
            for i in 0..n {
                let j = (i + 1) % n;
                if closed || j > 0 { let l = (a[j][0] - a[i][0]).hypot(a[j][1] - a[i][1]); self.m.quad_uv("Roof", at(a[i], za), at(a[j], za), at(b[j], zb), at(b[i], zb), [[0.0, za], [l, za], [l, zb], [0.0, zb]], [0.0; 2]) }
                if self.m.mid() && (closed || (i > 0 && j > 0)) { self.bar("Metal", at(a[i], za), at(b[i], zb), 0.3) }
            }
        }
        if self.m.near() && k.mf > 1 { let (p, z) = ring(k.hb() / k.h); self.mould("Metal", "Metal", &p, closed, &[[-0.05, z - 0.1], [0.1, z - 0.06], [0.1, z + 0.06], [-0.1, z + 0.12]]) }
        let (top, z) = ring(1.0);
        let curb = self.m.pick(vec![[-0.02, z - 0.16], [0.2, z - 0.1], [0.24, z + 0.12], [0.08, z + 0.2], [-0.26, z + 0.2], [-0.26, z - 0.12]], vec![[-0.02, z - 0.1], [0.24, z + 0.06], [0.06, z + 0.2], [-0.26, z + 0.2], [-0.26, z - 0.12]], vec![[-0.02, z - 0.1], [0.2, z + 0.2], [-0.26, z + 0.2], [-0.26, z - 0.12]]);
        self.mould("Metal", "Metal", &top, closed, &curb);
        self.flat("Lead", k.at(k.h), z - 0.1);
        self.cresting(&top, closed, z + 0.2);
        // what is free of it: to the next roof's foot where this one runs on, and clear of the turrets
        let i = k.ins(k.h) + 0.6;
        let mut t = [0, 1, 2, 3].map(|e| k.r[e] + if k.shut[[3, 0, 1, 2][e]] { i } else { 0.3 } * if e < 2 { 1.0 } else { -1.0 });
        let good = |q: &[f64; 4]| { let (a, b) = (q[2] - q[0], q[3] - q[1]); a.min(b).min(9.0) * 1000.0 + a * b };
        let clear = |e: usize| self.turrets.iter().fold(t, |mut q, c| { let r = c.r + 0.55; if c.c[e] < 0.0 { q[e] = q[e].max(c.c[e] + r) } else { q[e + 2] = q[e + 2].min(c.c[e] - r) } q });
        let (a, b) = (clear(0), clear(1));
        t = if good(&a) > good(&b) { a } else { b };
        if t[2] - t[0] >= 9.0 && t[3] - t[1] >= 9.0 { self.info.trays.push(Tray { x0: t[0], y0: t[1], x1: t[2], y1: t[3], z: z - 0.09 }) } else { self.lantern(t, z - 0.1) }
    }
    /// A row of pointed leaves along the curb, a finial at each corner; on a very small roof one tall spike.
    fn cresting(&mut self, top: &[V2], closed: bool, z: f64) {
        let n = top.len();
        if closed && (top[2][0] - top[0][0]).min(top[2][1] - top[0][1]) < 1.7 {
            if self.m.mid() { self.finial("Metal", [(top[0][0] + top[2][0]) / 2.0, (top[0][1] + top[2][1]) / 2.0], z - 0.3, 0.34, 2.0) }
            return;
        }
        let p = offset(top, closed, -0.08);
        let hid: Vec<Turret> = self.turrets.clone();
        let hid = |p: V2| hid.iter().any(|t| (t.c[0] - p[0]).hypot(t.c[1] - p[1]) < t.r + 0.1);
        for i in 0..n {
            let j = (i + 1) % n;
            if self.m.mid() && (closed || (i > 0 && j > 0)) && !hid(p[i]) { self.finial("Metal", p[i], z - 0.02, 0.2, 1.25) }
            if !closed && j == 0 { continue }
            let (w, l) = Wall::of(p[i], p[j]);
            if !self.m.near() { let (a, b) = (w.at(0.0, 0.0, z), w.at(l, 0.0, z)); let (c, d) = (add(b, [0.0, 0.0, 0.4]), add(a, [0.0, 0.0, 0.4])); self.m.quad("Metal", a, b, c, d); self.m.quad("Metal", b, a, d, c); continue }
            let k = (l / [1.15, 1.3, 1.7, 2.2][self.big]).round().max(1.0) as usize;
            for q in 0..k {
                let u = l * (q as f64 + 0.5) / k as f64;
                if hid(w.p(u, 0.0)) { continue }
                let g = if q % 4 == 2 { 1.3 } else { 1.0 };
                let mut v: Vec<V3> = [[-0.26, 0.0], [0.26, 0.0], [0.36, 0.32 * g], [0.0, 0.74 * g], [-0.36, 0.32 * g]].iter().map(|p| w.at(u + p[0], 0.0, z + p[1])).collect();
                self.m.poly("Metal", &v);
                v.reverse();
                self.m.poly("Metal", &v);
            }
        }
    }
    fn finial(&mut self, mat: &str, c: V2, z: f64, r: f64, h: f64) {
        self.revolve(mat, c, &self.m.pick(vec![[r * 0.8, z], [r * 0.5, z + h * 0.22], [r, z + h * 0.42], [r * 0.3, z + h * 0.62], [0.0, z + h]], vec![[r * 0.9, z], [r, z + h * 0.4], [0.0, z + h]], vec![[r * 1.2, z], [0.0, z + h]]), self.m.pick(5, 4, 4), 0.5)
    }
    fn chimney(&mut self, s: &Side, u: f64, e: f64) {
        let k = &self.roof[s.roof];
        let (o, z, h) = (-0.25 - k.lean * 0.5, zf(self.nw) + 0.4, zf(self.nw) + k.h + Dice::at([self.seed, 4.0, 0.0]).u(1.9, 2.6));
        let mut b = |mat: &str, g: f64, z0: f64, z1: f64, skip: &str| self.bx(&s.w, mat, u - e - g, u + e + g, o - 0.42 - g, o + 0.42 + g, z0, z1, skip);
        b("Wall", 0.0, z, h, "bt");
        b("Trim", 0.07, h - 0.95, h - 0.72, "");
        b("Trim", 0.14, h - 0.12, h + 0.2, "");
        if self.m.l == 1 { self.bx(&s.w, "Pot", u - e * 0.85, u + e * 0.85, o - 0.11, o + 0.11, h + 0.2, h + 0.72, "b") }
        if self.m.near() { let n = (e * 2.0 / 0.55).floor().max(1.0) as usize; for i in 0..n { let c = s.w.p(u + e * 0.9 * ((i as f64 + 0.5) / n as f64 * 2.0 - 1.0), o); self.revolve("Pot", c, &[[0.15, h + 0.2], [0.13, h + 0.72], [0.17, h + 0.74], [0.0, h + 0.86]], 5, 0.0) } }
    }
    /// On a flat too small for the game's rooftops: standing seams and a glass lantern over the stairs.
    fn lantern(&mut self, t: [f64; 4], z: f64) {
        let (w, l) = (t[2] - t[0], t[3] - t[1]);
        if w.min(l) < 2.2 { return }
        if self.m.near() { let k = (w / 1.4).round().max(1.0) as usize; for i in 0..=k { let x = t[0] + w * i as f64 / k as f64; self.m.bx("Lead", x - 0.035, t[1], z, x + 0.035, t[3], z + 0.06, "bfk") } }
        let (c, deep) = ([(t[0] + t[2]) / 2.0, (t[1] + t[3]) / 2.0], l > w);
        let (s, g) = (cl(w.min(l) * 0.24, 0.6, 1.3), cl(w.max(l) * 0.17, 0.8, 2.2));
        let (a, b) = if deep { (s, g) } else { (g, s) };
        self.m.bx("Metal", c[0] - a, c[1] - b, z, c[0] + a, c[1] + b, z + 0.5, "b");
        let (ra, rb, zr) = (if deep { 0.08 } else { g - s * 0.8 }, if deep { g - s * 0.8 } else { 0.08 }, z + 0.5 + s * 0.75);
        let (p, r) = (rect(c[0] - a, c[1] - b, c[0] + a, c[1] + b), rect(c[0] - ra, c[1] - rb, c[0] + ra, c[1] + rb));
        for i in 0..4 { let j = (i + 1) % 4; self.glp("Glass", &[at(p[i], z + 0.5), at(p[j], z + 0.5), at(r[j], zr), at(r[i], zr)]); if self.m.near() { self.bar("Sash", at(p[i], z + 0.5), at(r[i], zr), 0.09) } }
        self.m.poly("Metal", &r.iter().map(|p| at(*p, zr)).collect::<Vec<_>>());
    }
    /// A stone dormer that stands on the cornice, with a gable or a round head. A tall one goes up through two storeys
    /// between two stone posts.
    fn dormer(&mut self, w: &Wall, k: &Mass, c: f64, hw: f64, round: bool, tall: bool) {
        let z = zf(self.nw) + 0.2;
        let (o, z0, z1) = (0.1, z + 0.62, z + if tall { 4.75 } else { 2.48 });
        let back = -k.ins(z1 + 1.2 - z) - 0.4;
        let (j, e, zt) = (if tall { 0.36 } else { 0.24 }, 0.14, z1 + 0.24);
        let (a, b, rich, f) = (c - hw - j, c + hw + j, self.plain == 0, w.out(o));
        let p = |u: f64, o: f64, z: f64| w.at(u, o, z);
        // cheeks and front
        self.m.quad("Metal", p(a, back, z), p(a, o, z), p(a, o, zt), p(a, back, zt));
        self.m.quad("Metal", p(b, o, z), p(b, back, z), p(b, back, zt), p(b, o, zt));
        if self.m.l == 2 { self.q(&f, "Trim", a, b, 0.0, z, zt); self.q(&f, "WinFar2", c - hw, c + hw, 0.05, z0, z1) }
        else if self.plain == 2 { self.q(&f, "Trim", a, b, 0.0, z, zt); if tall { self.pane(&f, c - hw, c + hw, z0, z + 2.6); self.pane(&f, c - hw, c + hw, z + 3.25, z1) } else { self.pane(&f, c - hw, c + hw, z0, z1) } }
        else {
            self.q(&f, "Trim", a, c - hw, 0.0, z, zt);
            self.q(&f, "Trim", c + hw, b, 0.0, z, zt);
            let mut u = z;
            for (za, zb) in if tall { vec![(z0, z + 2.6), (z + 3.25, z1)] } else { vec![(z0, z1)] } {
                self.q(&f, "Trim", c - hw, c + hw, 0.0, u, za);
                self.jamb(&f, "Trim", c - hw, c + hw, 0.0, 0.14, za, zb + 0.2);
                self.sash(&f, c - hw, c + hw, -0.14, za, zb, 0.2);
                u = zb;
            }
            self.q(&f, "Trim", c - hw, c + hw, 0.0, u, zt);
        }
        // its head, a hand wider all round
        let rise = hw * if round { 0.64 } else { 0.56 } + 0.1;
        let n = if round { self.m.pick(6, 4, 2) } else { 2 };
        let top: Vec<V2> = (0..=n).map(|i| { let s = 2.0 * i as f64 / n as f64 - 1.0; [c + s * (hw + j + e), zt + rise * if n == 2 { 1.0 - s.abs() } else { (1.0 - s * s).max(0.0).sqrt() }] }).collect();
        let h = o + 0.12;
        self.m.poly("Trim", &top.iter().rev().map(|t| p(t[0], h, t[1])).collect::<Vec<_>>());
        for t in top.windows(2) { self.m.quad("Metal", p(t[0][0], h, t[0][1]), p(t[1][0], h, t[1][1]), p(t[1][0], back, t[1][1]), p(t[0][0], back, t[0][1])) }
        if tall && self.m.mid() { for (u, v) in [(a - 0.5, a), (b, b + 0.5)] {
            self.bx(w, "Trim", u, v, -1.3, o - 0.06, z, z + 2.35, "kb");
            self.bx(w, "Trim", u - 0.06, v + 0.06, -1.3, o + 0.02, z + 2.35, z + 2.55, "k");
            if self.m.near() { let q = w.p((u + v) / 2.0, o - 0.3); self.finial("Trim", q, z + 2.55, 0.22, 0.95) }
        } }
        if !rich { return }
        self.m.quad("Trim", p(a - e, o, zt), p(b + e, o, zt), p(b + e, h, zt), p(a - e, h, zt));
        for (u, f) in [(a + 0.02, "fr"), (b - 0.2, "fl")] { self.skin(w, "Trim", u, u + 0.18, o, o + 0.08, z0, z1, f) }
        self.skin(w, "Trim", c - hw - 0.1, c + hw + 0.1, o, o + 0.14, z0 - 0.12, z0, "ft");
        if round { self.skin(w, "Trim", c - 0.18, c + 0.18, h, h + 0.09, zt + 0.02, zt + rise + 0.18, "flrt") } else { self.disc(w, c, h + 0.01, zt + rise * 0.38, rise * 0.24, 6, "Metal") }
        if tall { self.bx(w, "Trim", a - 0.05, b + 0.05, o, o + 0.14, z + 2.72, z + 2.9, "k"); self.q(w, "Metal2", c - hw + 0.1, c + hw - 0.1, o + 0.03, z + 2.96, z + 3.18) }
    }
    /// a small metal dormer in the second of three storeys
    fn lucarne(&mut self, w: &Wall, k: &Mass, c: f64) {
        let z = zf(self.nw) + 0.2;
        let (z0, z1, hw) = (z + k.hb() + 0.35, z + k.hb() + 2.0, 0.52);
        let (o, back, a, b, zt) = (0.1 - k.ins(z0 - z), -k.ins(z1 + 0.5 - z) - 0.4, c - hw - 0.16, c + hw + 0.16, z1 + 0.14);
        let p = |u: f64, o: f64, z: f64| w.at(u, o, z);
        self.q(w, if self.m.l == 2 { "BayFar" } else { "Metal" }, a, b, o, z0 - 0.25, zt);
        self.m.quad("Metal", p(a, back, z0 - 0.25), p(a, o, z0 - 0.25), p(a, o, zt), p(a, back, zt));
        self.m.quad("Metal", p(b, o, z0 - 0.25), p(b, back, z0 - 0.25), p(b, back, zt), p(b, o, zt));
        let (l, r, t, h) = (a - 0.1, b + 0.1, zt + 0.46, o + 0.1);
        self.m.poly("Metal", &[p(l, h, zt), p(r, h, zt), p(c, h, t)]);
        self.m.quad("Metal", p(c, h, t), p(r, h, zt), p(r, back, zt), p(c, back, t));
        self.m.quad("Metal", p(l, h, zt), p(c, h, t), p(c, back, t), p(l, back, zt));
        if self.m.mid() { self.pane(&w.out(o), c - hw, c + hw, z0, z1) }
    }
    /// a round window in a metal hood, h over the eaves
    fn oval(&mut self, w: &Wall, k: &Mass, c: f64, h: f64) {
        let r = if self.lot.shape == 3 { 0.72 } else { 0.6 };
        if h + r + 0.2 > k.h || self.m.l == 2 { return }
        let (z, o, n) = (zf(self.nw) + 0.2 + h, 0.16 - k.ins(h - r), if self.plain == 0 { 10 } else { 8 });
        let back = -k.ins(h + r) - 0.3;
        self.disc(w, c, o, z, r, n, "Metal");
        self.disc(w, c, o + 0.02, z, r * 0.74, n, if self.m.near() { "Glass" } else { "WinFar2" });
        let q = |i: usize, o: f64| { let a = 2.0 * PI * (i as f64 + 0.5) / n as f64; w.at(c + a.cos() * r, o, z + a.sin() * r) };
        for i in 0..n / 2 { self.m.quad("Metal", q(i, o), q(i, back), q(i + 1, back), q(i + 1, o)) }
        if self.m.near() { self.q(w, "Sash", c - 0.03, c + 0.03, o + 0.035, z - r * 0.7, z + r * 0.7); self.q(w, "Sash", c - r * 0.7, c + r * 0.7, o + 0.03, z - 0.03, z + 0.03) }
    }
    // ---------------------------------------------------------------- turrets
    /// A round turret: floor for floor of what the wall beside it is, a stone drum that climbs beside the roof, a ribbed dome with a
    /// lantern.
    fn turret(&mut self, t: Turret) {
        let (nw, nb, mf, r) = (self.nw, self.nb, self.mf, t.r);
        let (ze, hs) = (zf(nw), if mf == 1 { 3.3 } else { 2.95 });
        let zd = ze + 0.2 + hs * mf as f64;
        let p = |a: f64, r: f64| { let a = a.to_radians(); [t.c[0] + a.cos() * r, t.c[1] + a.sin() * r] };
        let rank = if t.a == 135.0 { Rank::Back } else { Rank::Street };
        let facets = if self.m.near() { 11.0 } else { 20.0 }; // from afar it has nine flat sides
        let rf = if self.m.near() { r } else { r * 1.02 };
        for k in -4i32..=4 {
            let (open, a) = (k.abs() <= 2, t.a + 40.0 * k as f64);
            let mut parts: Vec<(f64, f64, &str, Vec<V2>)> = vec![];
            if open {
                if nb > 1 { parts.push((GH, zf(nb), "Base", (1..nb).map(|f| [zf(f) + 0.8, zf(f) + 2.85]).collect())) }
                let rows = |a: usize, b: usize| (a..b).map(|f| [zf(f) + 0.78, zf(f) + 2.88]).collect::<Vec<V2>>();
                parts.push((zf(nb), zf(self.fa), "Wall", rows(nb, self.fa)));
                if self.fa < nw { parts.push((zf(self.fa), ze, "Base", rows(self.fa, nw))) }
            }
            parts.push((ze, zd, "Base", (0..mf).map(|i| { let z = ze + 0.2 + hs * i as f64; [z + 0.6, z + hs - 0.62] }).collect()));
            let (w, l) = Wall::of(p(a - facets, rf), p(a + facets, rf));
            for (z0, z1, mat, holes) in parts {
                let round = z0 >= ze;
                if self.m.near() { // the piers beside it
                    let (v, lv) = Wall::of(p(a + 11.0, r), p(a + if !round && k == 2 { 22.0 } else { 29.0 }, r));
                    self.q(&v, mat, 0.0, lv, 0.0, z0, z1);
                    if k == -2 && !round { let (v, lv) = Wall::of(p(a - 22.0, r), p(a - 11.0, r)); self.q(&v, mat, 0.0, lv, 0.0, z0, z1) }
                }
                let (g, h) = if self.m.near() { (0.0, l) } else { (l * 0.24, l * 0.76) };
                if self.m.l == 2 { self.q(&w, mat, 0.0, l, 0.0, z0, z1); if mat == "Wall" { if k % 2 == 0 { for o in holes { self.q(&w, "WinFar", g, h, 0.05, o[0] - 0.1, o[1] + 0.2) } } } else { self.q(&w, "WinFar2", g, h, 0.05, holes[0][0], holes[holes.len() - 1][1]) } continue }
                let mut z = z0;
                for o in holes {
                    self.plain = self.worth(rank, o[0]);
                    if self.plain == 2 || rank == Rank::Back || o[0] > 26.0 { self.pane(&w, g, h, o[0], o[1]); continue }
                    self.q(&w, mat, 0.0, l, 0.0, z, o[0]);
                    self.jamb(&w, mat, 0.0, l, 0.0, 0.16, o[0], o[1] + 0.55);
                    self.sash(&w, 0.0, l, -0.16, o[0], o[1], 0.55);
                    self.skin(&w, "Trim", 0.0, l, -0.16, 0.08, o[0] - 0.14, o[0], "ft");
                    if self.plain == 0 { self.skin(&w, "Trim", -0.03, l + 0.03, 0.0, 0.09, o[1], o[1] + 0.26, "ft") }
                    z = o[1];
                }
                self.q(&w, mat, 0.0, l, 0.0, z, z1);
            }
        }
        // rings: the belts of the walls, and all round where it stands free
        let (n, m) = (self.m.pick(18, 9, 7), self.m.pick(10, 6, 5));
        let half = B::arc(&t, r, t.a - 104.0, t.a + 104.0, m);
        let mut round = B::arc(&t, r, t.a, t.a + 360.0, n);
        round.pop();
        let mut low = vec![(zf(nb), 0.46)];
        if nb > 1 && self.m.near() { low.push((GH - 0.06, 0.2)) }
        if self.fa < nw && self.m.mid() { low.push((zf(self.fa), 0.46)) }
        for (z, o) in low { let q = self.hoop(z, o, false); self.mould("Trim", "Trim", &half, false, &q) }
        let mut high = vec![(ze, 0.62, true), (zd, 0.42, true)];
        if self.m.mid() { for i in 1..mf { high.push((ze + 0.2 + hs * i as f64, 0.2, false)) } }
        for (z, o, c) in high { let q = self.hoop(z, o, c); self.mould("Trim", if z == zd { "Gutter" } else { "Trim" }, &round, true, &q) }
        self.plain = self.worth(rank, ze);
        if self.m.mid() && t.a != 135.0 { let a = B::arc(&t, r + 0.48, t.a - 130.0, t.a + 130.0, self.m.pick(13, 8, 6)); self.iron(&a, ze + 0.16, 0.85) }
        // the dome: a bell, its ribs, a lantern
        let (z, rd) = (zd + 0.22, r + 0.06);
        let prof: Vec<V2> = self.m.pick(vec![[1.0, 0.0], [0.99, 0.28], [0.9, 0.64], [0.7, 0.97], [0.45, 1.18], [0.24, 1.3]], vec![[1.0, 0.0], [0.98, 0.36], [0.8, 0.84], [0.5, 1.13], [0.24, 1.3]], vec![[1.0, 0.0], [0.86, 0.74], [0.2, 1.3]]).iter().map(|q: &V2| [q[0] * rd, z + q[1] * rd]).collect();
        self.revolve("Dome", t.c, &prof, n, t.a / 360.0 * n as f64 + 0.5);
        if self.m.near() { for i in 0..9 {
            let a = t.a + 20.0 + 40.0 * i as f64;
            for q in prof.windows(2) { let e = |q: V2, s: f64| { let b = p(a + s * 3.2 * rd / q[0].max(0.5), q[0] + 0.05); [b[0], b[1], q[1] + 0.03] }; self.m.quad("Metal", e(q[0], -1.0), e(q[0], 1.0), e(q[1], 1.0), e(q[1], -1.0)) }
        } }
        let (zt, rl, h, n) = (z + 1.3 * rd, rd * 0.31, rd * 0.56, self.m.pick(8, 6, 4));
        self.revolve("Trim", t.c, &self.m.pick(vec![[rl * 1.25, zt - 0.12], [rl * 1.25, zt + 0.06], [rl * 0.86, zt + 0.1], [rl * 0.86, zt + h]], vec![[rl * 1.25, zt - 0.12], [rl * 0.86, zt + 0.1], [rl * 0.86, zt + h]], vec![[rl * 0.9, zt - 0.1], [rl * 0.9, zt + h]]), n, 0.0);
        if self.m.near() { for i in 0..n { let (a, s) = (360.0 * (i as f64 + 0.5) / n as f64, 99.0 / n as f64); let (w, l) = Wall::of(p(a - s, rl * 0.87), p(a + s, rl * 0.87)); self.gl(&w, "Glass", 0.0, l, 0.0, zt + 0.18, zt + h - 0.08) } }
        self.revolve("Metal", t.c, &self.m.pick(vec![[rl * 1.2, zt + h - 0.04], [rl * 1.2, zt + h + 0.08], [rl * 0.6, zt + h + rl * 0.85], [0.06, zt + h + rl * 1.2], [0.0, zt + h + rl * 1.2 + 1.0]], vec![[rl * 1.2, zt + h], [0.1, zt + h + rl * 1.1], [0.0, zt + h + rl * 1.2 + 1.0]], vec![[rl * 1.2, zt + h], [0.0, zt + h + rl * 1.6]]), n, 0.0);
    }
    fn hoop(&self, z: f64, o: f64, cornice: bool) -> Vec<V2> {
        if cornice { return self.m.pick(vec![[0.0, z - 0.5], [o * 0.8, z - 0.24], [o, z - 0.04], [o, z + 0.1], [-0.2, z + 0.2]], vec![[0.0, z - 0.5], [o, z - 0.04], [o, z + 0.1], [-0.2, z + 0.2]], vec![[0.0, z - 0.45], [o, z + 0.06], [-0.2, z + 0.2]]) }
        self.m.pick(vec![[0.0, z - 0.3], [o, z - 0.03], [o, z + 0.12], [-0.02, z + 0.18]], vec![[0.0, z - 0.3], [o, z - 0.03], [-0.02, z + 0.18]], vec![[0.0, z - 0.3], [o, z - 0.03], [-0.02, z + 0.18]])
    }
}

// ==================================================================== the ground floor
/// what stands in a bay of the ground floor
#[derive(Clone, Copy, PartialEq)]
enum Use { Window, Main, Door, Shop { door: bool }, Glazed }

impl B<'_> {
    fn ground(&mut self) {
        let (hw, hd, g) = (self.lot.w / 2.0, self.lot.d / 2.0, self.lot.ground);
        self.m.bx("Pave", -hw, -hd, 0.0, hw, hd, PAVE, "b");
        self.setts();
        self.plain = self.worth(Rank::Street, 0.0);
        let low = self.low.clone();
        let south = |s: &Side| s.rank == Rank::Street && s.w.d[0] > 0.9;
        // the house door: in the bay nearest the middle of the south front
        let mid = (self.x0 + self.x1) / 2.0;
        let mut main = (f64::MAX, 0, 0);
        for (i, s) in low.iter().enumerate() { if south(s) { for (j, b) in s.bays.iter().enumerate() { let k = (s.w.p(b.mid(), 0.0)[0] - mid).abs(); if k < main.0 - 0.01 { main = (k, i, j) } } } }
        for (i, s) in low.iter().enumerate() {
            if s.bays.is_empty() { self.solid(&s.w, 0.0, s.l); continue }
            if s.rank == Rank::Back { self.rear(s, s.w.d[0] < -0.9 && s.roof == 0); continue }
            let here = if i == main.1 { Some(main.2) } else { None };
            if g == 3 && south(s) && s.l > 2.6 { self.q(&s.w, "Base", 0.0, s.l, 0.0, 0.0, GH); self.winter(s, here); continue }
            for (a, b, _) in &s.strips { self.solid(&s.w, *a, *b) }
            let n = s.bays.len();
            for (j, b) in s.bays.iter().enumerate() {
                let u = match g {
                    _ if here == Some(j) => Use::Main,
                    2 => Use::Shop { door: n == 1 || j % 3 == 1 },
                    3 => if n > 2 && j == n / 2 { Use::Door } else { Use::Glazed },
                    _ => if !south(s) && j == n / 2 && n > 1 { Use::Door } else { Use::Window },
                };
                self.street_bay(&s.w, b, u);
            }
            if let Some(j) = here { self.entrance(s, &s.bays[j]) }
        }
        for t in self.turrets.clone() { self.turret_foot(t) }
    }
    /// broad paving slabs, close up only
    fn setts(&mut self) {
        let (hw, hd, x1, y0) = (self.lot.w / 2.0, self.lot.d / 2.0, self.x1, self.y0);
        self.m.close_up(|m| {
            let mut line = |a: f64, b: f64, c: f64, d: f64| m.quad("Joint", [a, b, PAVE + 0.006], [c, b, PAVE + 0.006], [c, d, PAVE + 0.006], [a, d, PAVE + 0.006]);
            let n = (hw * 2.0 / 1.2).round() as usize;
            for i in 1..n { let x = -hw + 2.0 * hw * i as f64 / n as f64; line(x - 0.012, -hd, x + 0.012, y0) }
            let n = (hd * 2.0 / 1.2).round() as usize;
            for i in 1..n { let y = -hd + 2.0 * hd * i as f64 / n as f64; line(x1, y - 0.012, hw, y + 0.012) }
            line(-hw, -hd + 0.45, hw, -hd + 0.474); line(hw - 0.474, -hd, hw - 0.45, hd);
        });
    }
    /// a solid piece of the rusticated base, with its plinth and its joints
    fn solid(&mut self, w: &Wall, a: f64, b: f64) {
        if b - a < 0.01 { return }
        self.q(w, "Base", a, b, 0.0, 0.0, GH);
        if b - a > 0.12 { self.bx(w, "Trim", a, b, 0.0, 0.08, 0.0, 0.62, "kb"); self.joints(w, a, b, 0.62, GH - 0.4) }
    }
    fn joints(&mut self, w: &Wall, a: f64, b: f64, z0: f64, z1: f64) {
        let n = ((z1 - z0) / 0.6).round().max(1.0) as usize;
        self.m.close_up(|m| for i in 0..n { let z = z0 + (z1 - z0) * (i as f64 + 1.0) / n as f64; m.quad("Joint", w.at(a, 0.012, z - 0.03), w.at(b, 0.012, z - 0.03), w.at(b, 0.012, z + 0.03), w.at(a, 0.012, z + 0.03)) });
    }
    /// A wall with a round-headed opening: `zs` its sill, `sp` where the arch springs. Returns the outline of the opening from the
    /// left foot over the arch to the right one.
    #[allow(clippy::too_many_arguments)]
    fn arched(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, c: f64, hw: f64, zs: f64, sp: f64, rise: f64, top: f64, dp: f64) -> Vec<V2> {
        let n = self.m.pick(8, 5, 4);
        let mut line = vec![[c - hw, zs]];
        line.extend((0..=n).map(|i| { let a = PI * i as f64 / n as f64; [c - a.cos() * hw, sp + a.sin() * rise] }));
        line.push([c + hw, zs]);
        let mut p = vec![[u0, zs]];
        p.extend(line.iter());
        p.extend([[u1, zs], [u1, top], [u0, top]]);
        self.m.poly_uv(mat, &p.iter().map(|q| w.at(q[0], 0.0, q[1])).collect::<Vec<_>>(), &p, [0.0; 2]);
        for q in line.windows(2) { self.m.quad(mat, w.at(q[0][0], -dp, q[0][1]), w.at(q[1][0], -dp, q[1][1]), w.at(q[1][0], 0.0, q[1][1]), w.at(q[0][0], 0.0, q[0][1])) }
        line
    }
    /// the sides and the head of a square opening
    fn reveal(&mut self, w: &Wall, a: f64, b: f64, dp: f64, z0: f64, z1: f64) { self.jamb(w, "Base", a, b, 0.0, dp, z0, z1); self.skin(w, "Base", a, b, -dp, 0.0, z1, z1, "b") }
    /// a pair of glazed doors between a and b
    fn leaves_of(&mut self, w: &Wall, a: f64, b: f64, o: f64, z1: f64) {
        self.gl(w, "Shop", a, b, o, PAVE, z1);
        let n = if b - a > 1.25 { 2 } else { 1 };
        if !self.m.near() { for i in 0..=n { let u = (a + (b - a) * i as f64 / n as f64).max(a + 0.08).min(b - 0.08); self.q(w, "Door", u - 0.09, u + 0.09, o + 0.05, PAVE, z1) } self.q(w, "Door", a, b, o + 0.05, PAVE, PAVE + 0.45); return }
        for i in 0..n {
            let (p, q) = (a + (b - a) * i as f64 / n as f64 + 0.015, a + (b - a) * (i + 1) as f64 / n as f64 - 0.015);
            for (u, v) in [(p, p + 0.14), (q - 0.14, q)] { self.bx(w, "Door", u, v, o, o + 0.08, PAVE, z1, "kb") }
            self.bx(w, "Door", p + 0.14, q - 0.14, o, o + 0.07, PAVE, PAVE + 0.55, "kblr"); self.bx(w, "Door", p + 0.14, q - 0.14, o, o + 0.07, z1 - 0.14, z1, "klr");
            let e = if n == 2 && i == 0 { q - 0.07 } else { p + 0.07 };
            self.bx(w, "Brass", e - 0.025, e + 0.025, o + 0.08, o + 0.15, PAVE + 0.8, PAVE + 1.35, "");
        }
    }
    fn way_in(&mut self, w: &Wall, u: f64, o: f64, rank: u8) { let p = w.p(u, o); self.ways.push((rank, p)) }
    fn street_bay(&mut self, w: &Wall, b: &Bay, k: Use) {
        let (c, near) = (b.mid(), self.m.near());
        if self.m.l == 2 { self.q(w, "Base", b.u0, b.u1, 0.0, 0.0, GH) }
        if let Use::Shop { door } = k { return self.shop(w, b, door) }
        let (main, glazed) = (k == Use::Main, k == Use::Glazed);
        let door = main || k == Use::Door;
        let hw = if main { cl(b.w() * 0.38, 0.75, 1.3) } else if glazed { cl(b.w() * 0.38, 0.6, 1.35) } else { cl(b.w() * 0.29, 0.5, 0.95) };
        let (zs, sp) = (if door { PAVE } else if glazed { 0.5 } else { 1.05 }, if main { 2.85 } else { 2.7 });
        let rise = hw.min(1.12);
        if door { self.way_in(w, c, 0.0, if main { 0 } else { 1 }) }
        if self.m.l == 2 { return self.q(w, "ShopFar", c - hw, c + hw, 0.05, zs + 0.1, sp + rise * 0.75) }
        // the wall under the sill, with the plinth
        for (u, v) in if door { vec![(b.u0, c - hw), (c + hw, b.u1)] } else { vec![(b.u0, b.u1)] } { self.q(w, "Base", u, v, 0.0, 0.0, zs); self.bx(w, "Trim", u, v, 0.0, 0.08, 0.0, if door { 0.62 } else { zs.min(0.62) }, "kb") }
        let line = self.arched(w, "Base", b.u0, b.u1, c, hw, zs, sp, rise, GH, 0.4);
        self.joints(w, b.u0, c - hw, 0.62, sp); self.joints(w, c + hw, b.u1, 0.62, sp);
        // glass behind it
        let (o, bars) = (-0.4, if glazed { "Sash" } else { "Door" });
        self.glp(if door { "Shop" } else { "Glass" }, &line.iter().rev().map(|q| w.at(q[0], o, q[1])).collect::<Vec<_>>());
        if door {
            self.leaves_of(w, c - hw.min(0.85), c + hw.min(0.85), o + 0.02, sp - 0.3);
            if hw > 0.9 { for (u, v) in [(c - hw, c - 0.85), (c + 0.85, c + hw)] { self.q(w, "Door", u, v, o + 0.05, PAVE, 0.7) } }
            self.q(w, "Base", c - hw, c + hw, 0.0, 0.0, PAVE);
        }
        let n = if glazed { ((hw * 2.0) / 0.55).round().max(2.0) as usize } else { 2 };
        let head = |u: f64| sp + rise * (1.0 - ((u - c) / hw).powi(2)).max(0.0).sqrt();
        if near {
            for i in 1..n { let u = c - hw + 2.0 * hw * i as f64 / n as f64; self.q(w, bars, u - 0.035, u + 0.035, o + 0.05, if door { sp } else { zs }, head(u)) }
            self.bx(w, bars, c - hw, c + hw, o, o + 0.1, sp - 0.32, sp - 0.2, "klr");
            for q in line.windows(2) { let k = |p: V2| [c + (p[0] - c) * 0.88, if p[1] > sp { sp + (p[1] - sp) * 0.88 } else { p[1] }]; let (a, b) = (q[0], q[1]); let (d, e) = (k(b), k(a)); self.m.quad(bars, w.at(e[0], o + 0.05, e[1]), w.at(d[0], o + 0.05, d[1]), w.at(b[0], o + 0.05, b[1]), w.at(a[0], o + 0.05, a[1])) }
        } else { self.q(w, bars, c - hw, c + hw, o + 0.04, sp - 0.34, sp - 0.18) }
        // the ring of stones, its keystone
        let m = self.m.pick(8, 5, 4);
        let ring = |g: f64| -> Vec<V2> { (0..=m).map(|i| { let a = PI * i as f64 / m as f64; [c - a.cos() * (hw + g), sp + a.sin() * (rise + g)] }).collect() };
        let (r0, r1, h) = (ring(0.0), ring(0.3), 0.08);
        for i in 0..m {
            let (a, b, d, e) = (r0[i], r0[i + 1], r1[i + 1], r1[i]);
            self.m.quad("Trim", w.at(a[0], h, a[1]), w.at(b[0], h, b[1]), w.at(d[0], h, d[1]), w.at(e[0], h, e[1]));
            if near { self.m.quad("Trim", w.at(e[0], h, e[1]), w.at(d[0], h, d[1]), w.at(d[0], 0.0, d[1]), w.at(e[0], 0.0, e[1])) }
        }
        self.bx(w, "Trim", c - 0.17, c + 0.17, 0.0, 0.24, sp + rise - 0.06, sp + rise + 0.5, if near { "k" } else { "klrb" });
        if !door && near { self.skin(w, "Trim", c - hw - 0.12, c + hw + 0.12, -0.4, 0.14, zs - 0.16, zs, "ftlr") }
        if k == Use::Window { // an iron basket before it
            self.bx(w, "Trim", c - hw - 0.1, c + hw + 0.1, 0.0, 0.34, zs - 0.3, zs - 0.14, "k");
            if near { self.iron(&[w.p(c - hw - 0.05, 0.02), w.p(c - hw - 0.05, 0.3), w.p(c + hw + 0.05, 0.3), w.p(c + hw + 0.05, 0.02)], zs - 0.14, 0.62) }
        }
    }
    fn shop(&mut self, w: &Wall, b: &Bay, door: bool) {
        let (c, hw, near) = (b.mid(), b.w() / 2.0 - 0.27, self.m.near());
        let (a, e, o, z1) = (c - hw, c + hw, -0.3, 3.42);
        let wide = hw > 1.0;
        if door { self.way_in(w, if wide { a + 0.62 } else { c }, 0.0, 2) }
        if self.m.l == 2 { self.q(w, "ShopFar", a, e, 0.05, 0.35, 2.7) } else {
            self.solid(w, b.u0, a); self.solid(w, e, b.u1);
            self.q(w, "Base", a, e, 0.0, z1, GH);
            self.reveal(w, a, e, 0.3, PAVE, z1);
            let (d0, d1) = if !door { (e, e) } else if wide { (a + 0.08, a + 1.16) } else { (c - 0.5, c + 0.5) };
            self.gl(w, "Shop", a, e, o, PAVE, z1);
            for (u, v) in if door { vec![(a, d0), (d1, e)] } else { vec![(a, e)] } {
                if v - u < 0.05 { continue }
                if v - u > 0.3 { self.bx(w, "Door", u, v, o, o + 0.16, 0.0, 0.62, if near { "kb" } else { "klrb" }) }
                if !near { continue }
                let n = ((v - u) / 1.0).round().max(1.0) as usize;
                for i in 0..=n { let t = (u + (v - u) * i as f64 / n as f64).max(u + 0.035).min(v - 0.035); self.bx(w, "Door", t - 0.035, t + 0.035, o, o + 0.07, 0.62, z1, "kbt") }
                if v - u > 0.7 { self.goods(w, u + 0.12, v - 0.12, o) }
            }
            self.bx(w, "Door", a, e, o, o + 0.09, 2.52, 2.62, "klr"); self.bx(w, "Door", a, e, o, o + 0.1, z1 - 0.12, z1, "klr");
            if door { self.leaves_of(w, d0, d1, o + 0.03, 2.5); self.q(w, "Pave", d0, d1, 0.0, 0.0, PAVE) }
        }
        // the board over it, framed, and its awning
        let (za, zb, p, q) = (3.78, 4.32, a - 0.02, e + 0.02);
        self.bx(w, "Door", p - 0.07, q + 0.07, 0.0, 0.12, za - 0.08, zb + 0.08, if near { "k" } else { "klrb" });
        // (too short for a name it stays a painted one)
        if q - p >= 1.6 {
            if self.m.mid() { self.q(w, "Sign", p, q, 0.135, za, zb) }
            let s = w.at(c, 0.135, (za + zb) / 2.0);
            self.info.boards.push(Board { x: s[0], y: s[1], z: s[2], face: w.face(), w: q - p, h: zb - za });
        }
        self.awning(w, a - 0.05, e + 0.05, 3.62, 2.72, 1.25);
    }
    /// what lies in a shop window
    fn goods(&mut self, w: &Wall, a: f64, b: f64, o: f64) {
        let mut q = Dice::at(w.at(a, 0.0, 4.0));
        let n = ((b - a) / 0.55).floor().max(1.0) as usize;
        for i in 0..n { if q.f() < 0.3 { continue } let u = a + (b - a) * (i as f64 + 0.5) / n as f64; let (h, k) = (q.u(0.25, 0.95), q.u(0.1, 0.2)); let mat = ["Glow", "Cloth2", "Brass"][q.n(3)]; self.m.close_up(|m| m.quad(mat, w.at(u - k, o + 0.02, 0.7), w.at(u + k, o + 0.02, 0.7), w.at(u + k * 0.8, o + 0.02, 0.7 + h), w.at(u - k * 0.8, o + 0.02, 0.7 + h))) }
    }
    /// plain cloth, or striped: the whole house has the one or the other
    fn cloth(&self, i: usize) -> &'static str {
        let striped = Dice::at([self.seed, 6.0, 6.0]).f() < 0.6;
        if striped && !self.m.near() { "ClothFar" } else if striped && i % 2 == 1 { "Cloth2" } else { "Cloth" }
    }
    #[allow(clippy::too_many_arguments)]
    fn awning(&mut self, w: &Wall, a: f64, b: f64, z1: f64, z0: f64, out: f64) {
        let p = |u: f64, o: f64, z: f64| w.at(u, o, z);
        let n = if self.cloth(1) == "Cloth2" { (((b - a) / 0.36).round() as usize) | 1 } else { 1 };
        for i in 0..n {
            let (u, v, m) = (a + (b - a) * i as f64 / n as f64, a + (b - a) * (i + 1) as f64 / n as f64, self.cloth(i));
            self.m.quad(m, p(u, out, z0), p(v, out, z0), p(v, 0.03, z1), p(u, 0.03, z1));
            if self.m.mid() { self.m.quad(m, p(u, out, z0 - 0.24), p(v, out, z0 - 0.24), p(v, out, z0), p(u, out, z0)) }
        }
        let mat = self.cloth(0);
        if self.m.near() { self.m.quad(mat, p(a, 0.03, z1 - 0.03), p(b, 0.03, z1 - 0.03), p(b, out - 0.02, z0 - 0.03), p(a, out - 0.02, z0 - 0.03)); self.m.quad(mat, p(b, out - 0.02, z0 - 0.24), p(a, out - 0.02, z0 - 0.24), p(a, out - 0.02, z0), p(b, out - 0.02, z0)) }
        if self.m.mid() { self.m.poly(mat, &[p(b, out, z0), p(b, 0.03, z0), p(b, 0.03, z1)]); self.m.poly(mat, &[p(a, 0.03, z0), p(a, out, z0), p(a, 0.03, z1)]) }
    }
    /// the back: small windows and a door for the coal and the cook
    fn rear(&mut self, s: &Side, door: bool) {
        self.plain = self.worth(Rank::Back, 0.0);
        for (a, b, _) in &s.strips { self.solid(&s.w, *a, *b) }
        for (j, b) in s.bays.iter().enumerate() {
            let (c, hw) = (b.mid(), b.half() * 0.9);
            if self.m.l == 2 { self.q(&s.w, "Base", b.u0, b.u1, 0.0, 0.0, GH); self.q(&s.w, "WinFar2", c - hw, c + hw, 0.05, 1.2, 3.2); continue }
            let d = door && j == 0;
            let (z0, z1) = if d { (PAVE, 2.5) } else { (1.25, 3.2) };
            self.solid(&s.w, b.u0, c - hw); self.solid(&s.w, c + hw, b.u1);
            if d {
                self.q(&s.w, "Base", c - hw, c + hw, 0.0, 0.0, z0);
                self.reveal(&s.w, c - hw, c + hw, REC, z0, z1);
                self.q(&s.w, "Door", c - hw, c + hw, -REC, z0, z1);
                self.q(&s.w, "Base", c - hw, c + hw, 0.0, z1, GH);
                if self.m.near() { self.bx(&s.w, "Trim", c - hw - 0.2, c + hw + 0.2, 0.0, 0.5, z1 + 0.1, z1 + 0.22, "k") }
            } else if self.plain == 2 { self.q(&s.w, "Base", c - hw, c + hw, 0.0, 0.0, GH); self.window(&s.w, c, hw, z0, z1, Dress::Bare, "Base") }
            else { self.q(&s.w, "Base", c - hw, c + hw, 0.0, 0.0, z0); self.q(&s.w, "Base", c - hw, c + hw, 0.0, z1, GH); self.window(&s.w, c, hw, z0, z1, Dress::Bare, "Base") }
        }
        self.plain = self.worth(Rank::Street, 0.0);
    }
    /// What marks the house door: a canopy of glass with two lamps and a carpet, or a stone hood; a clipped bush on either side.
    fn entrance(&mut self, s: &Side, b: &Bay) {
        let (w, c, h) = (s.w, b.mid(), cl(b.w() * 0.4, 0.95, 1.6).min(b.w() / 2.0 + 0.05)); // (clear of the shop signs beside it)
        let room = self.lot.d / 2.0 + self.y0;
        if self.lot.ground == 1 {
            self.canopy(&w, c, cl(b.w() * 0.5 + 0.35, 1.2, 1.95), 4.22);
            if self.m.mid() { self.m.quad("Carpet", w.at(c - 0.75, 0.05, PAVE + 0.015), w.at(c - 0.75, room - 0.02, PAVE + 0.015), w.at(c + 0.75, room - 0.02, PAVE + 0.015), w.at(c + 0.75, 0.05, PAVE + 0.015)) }
        } else {
            self.bx(&w, "Trim", c - h - 0.1, c + h + 0.1, 0.0, 0.8, 4.12, 4.36, "k");
            if self.m.near() { for u in [c - h, c + h] { self.bx(&w, "Trim", u - 0.12, u + 0.12, 0.0, 0.55, 3.62, 4.12, "k") } }
        }
        if self.m.near() { for u in [c - h, c + h] { self.bx(&w, "Iron", u - 0.03, u + 0.03, 0.0, 0.26, 2.64, 2.7, ""); let p = w.at(u, 0.24, 2.7); self.globe(p, 0.14) } }
        for t in [-1.0, 1.0] { let q = w.p(c + t * (h + 0.35), (room * 0.5).min(0.5)); self.tub(q) }
    }
    /// a clipped bush in a tub
    fn tub(&mut self, c: V2) {
        if self.m.l == 2 { return }
        self.m.bx("Tub", c[0] - 0.29, c[1] - 0.29, PAVE, c[0] + 0.29, c[1] + 0.29, PAVE + 0.52, "b");
        if self.m.near() { self.m.bx("Tub", c[0] - 0.33, c[1] - 0.33, PAVE + 0.44, c[0] + 0.33, c[1] + 0.33, PAVE + 0.54, "b") }
        self.leaves([c[0], c[1], PAVE + 0.5], 0.36, 0.72, &[[0.7, 0.0], [1.0, 0.45], [0.8, 0.85], [0.3, 1.0]]);
    }
    fn globe(&mut self, c: V3, r: f64) { self.revolve("Glow", [c[0], c[1]], &[[r * 0.45, c[2]], [r * 0.95, c[2] + r * 0.6], [r * 0.95, c[2] + r * 1.3], [0.0, c[2] + r * 2.0]], self.m.pick(8, 6, 4), 0.0) }
    /// The canopy: a bowed fan of glass on an iron frame, hung from the wall.
    fn canopy(&mut self, w: &Wall, c: f64, h: f64, z: f64) {
        let (out, n, near) = (2.0, self.m.pick(8, 6, 3), self.m.near());
        let front: Vec<V2> = (0..=n).map(|i| { let t = 2.0 * i as f64 / n as f64 - 1.0; [c + t * h, out - 0.55 * t * t] }).collect();
        let (lift, th) = (0.38, 0.16);
        // glass: high at the wall, low at the edge
        for (i, q) in front.windows(2).enumerate() {
            let (a, b) = (q[0], q[1]);
            let (ia, ib) = (c + (a[0] - c) * 0.62, c + (b[0] - c) * 0.62);
            let f = [w.at(a[0], a[1], z), w.at(b[0], b[1], z), w.at(ib, 0.02, z + lift), w.at(ia, 0.02, z + lift)];
            self.glp("Shop", &f);
            self.m.quad("Metal", w.at(a[0], a[1], z - th), w.at(b[0], b[1], z - th), w.at(b[0], b[1], z + 0.05), w.at(a[0], a[1], z + 0.05));
            if i > 0 && self.m.mid() { self.bar("Metal", w.at(a[0], a[1], z + 0.02), w.at(ia, 0.03, z + lift + 0.02), if near { 0.07 } else { 0.2 }) }
            if !near { continue }
            let r: Vec<V3> = f.iter().rev().map(|p| add(*p, [0.0, 0.0, -0.05])).collect(); self.glp("Shop", &r);
            self.m.quad("Metal", w.at(b[0], b[1] - 0.05, z - th), w.at(a[0], a[1] - 0.05, z - th), w.at(a[0], a[1] - 0.05, z + 0.05), w.at(b[0], b[1] - 0.05, z + 0.05));
            self.m.quad("Metal", w.at(a[0], a[1], z + 0.05), w.at(b[0], b[1], z + 0.05), w.at(b[0], b[1] - 0.05, z + 0.05), w.at(a[0], a[1] - 0.05, z + 0.05));
            // a lit band of glass under the edge
            self.m.close_up(|m| { m.quad("Glow", w.at(a[0], a[1] - 0.02, z - th - 0.13), w.at(b[0], b[1] - 0.02, z - th - 0.13), w.at(b[0], b[1] - 0.02, z - th), w.at(a[0], a[1] - 0.02, z - th)); m.quad("Glow", w.at(b[0], b[1] - 0.03, z - th - 0.13), w.at(a[0], a[1] - 0.03, z - th - 0.13), w.at(a[0], a[1] - 0.03, z - th), w.at(b[0], b[1] - 0.03, z - th)) });
        }
        // its cheeks
        for (q, t) in [(front[0], false), (front[n], true)] { let i = c + (q[0] - c) * 0.62; let p = [w.at(q[0], q[1], z - th), w.at(i, 0.02, z - th), w.at(i, 0.02, z + lift), w.at(q[0], q[1], z + 0.05)]; if t { self.m.poly("Metal", &p) } else { self.m.poly("Metal", &[p[1], p[0], p[3], p[2]]) } }
        if near { for t in [-0.62, 0.62] { self.bar("Iron", w.at(c + t * h, out - 0.55 * 0.38 - 0.1, z), w.at(c + t * h * 0.8, 0.06, z + 1.75), 0.05); self.disc(w, c + t * h * 0.8, 0.09, z + 1.75, 0.16, 8, "Iron") } }
    }
    /// The winter garden: round arches of white iron and glass on a low wall, a curved glass roof against the house.
    fn winter(&mut self, s: &Side, main: Option<usize>) {
        let (w, near) = (s.w, self.m.near());
        let room = self.lot.d / 2.0 + w.a[1]; // how far the lot runs before this wall
        let dp = (room - 1.4).max(room * 0.5);
        // (beside the forward middle of shape 3 it runs on, so that the three stretches are one)
        let end = |u: f64, v: f64| if self.lot.shape == 3 && w.at(u, 0.0, 0.0)[0].abs() < self.lot.w / 2.0 - 1.5 { u } else { v };
        let (a, b) = (end(0.0, s.bays[0].u0 - 0.25), end(s.l, s.bays[s.bays.len() - 1].u1 + 0.25));
        let (f, prof) = (w.out(dp), [[dp, 3.42], [dp * 0.86, 3.88], [dp * 0.55, 4.26], [0.0, 4.46]]);
        // arches: one a bay, two where the bay is wide
        let (mut cut, mut door) = (vec![a], usize::MAX);
        for (j, b0) in s.bays.iter().enumerate() {
            let (u0, u1) = (if j == 0 { a } else { b0.u0 }, if j + 1 == s.bays.len() { b } else { b0.u1 });
            if u0 > cut[cut.len() - 1] + 0.05 { cut.push(u0) } // (a strip between two stretches has a narrow arch of its own)
            if main == Some(j) { door = cut.len() - 1; self.way_in(&w, (cut[door] + u1) / 2.0, dp, 0); cut.push(u1); continue }
            if u1 - u0 > 2.9 { cut.push((u0 + u1) / 2.0) }
            cut.push(u1);
        }
        if self.m.l == 2 {
            self.q(&f, "WinterFar", a, b, 0.0, 0.0, 3.42); self.q(&f, "Sash", a, b, 0.06, 3.1, 3.5);
            self.m.quad("WinterRoof", w.at(a, dp, 3.42), w.at(b, dp, 3.42), w.at(b, 0.0, 4.46), w.at(a, 0.0, 4.46));
            self.m.poly("WinterFar", &[w.at(b, dp, 0.0), w.at(b, 0.0, 0.0), w.at(b, 0.0, 4.46), w.at(b, dp, 3.42)]);
            return self.m.poly("WinterFar", &[w.at(a, 0.0, 0.0), w.at(a, dp, 0.0), w.at(a, dp, 3.42), w.at(a, 0.0, 4.46)]);
        }
        for (i, q) in cut.windows(2).enumerate() {
            let (u0, u1, way) = (q[0], q[1], i == door);
            let (c, hw) = ((u0 + u1) / 2.0, (u1 - u0) / 2.0 - 0.13);
            let (rise, zs) = (hw.min(0.95), if way { PAVE } else { 0.62 });
            let sp = 3.02 - rise;
            if !way { self.bx(&f, "Trim", u0, u1, -0.12, 0.08, 0.0, zs, if near { "kb" } else { "klrb" }) } else { self.q(&f, "Trim", u0, u1, 0.0, 0.0, PAVE) }
            let line = self.arched(&f, "Sash", u0, u1, c, hw, zs, sp, rise, 3.42, 0.08);
            self.glp("Shop", &line.iter().rev().map(|q| f.at(q[0], -0.08, q[1])).collect::<Vec<_>>());
            let n = ((hw * 2.0) / 0.58).round().max(2.0) as usize;
            let t = if near { 0.028 } else { 0.05 };
            if way {
                let d = hw.min(0.8);
                self.leaves_of(&f, c - d, c + d, -0.05, 2.45);
                self.q(&f, "Sash", c - hw, c + hw, -0.03, 2.45, 2.6);
                for u in [c - d, c + d] { self.q(&f, "Sash", u - 0.05, u + 0.05, -0.035, PAVE, 2.9) }
            } else {
                for i in 1..n { let u = c - hw + 2.0 * hw * i as f64 / n as f64; let zt = sp + rise * (1.0 - ((u - c) / hw).powi(2)).max(0.0).sqrt(); self.q(&f, "Sash", u - t, u + t, -0.04, zs, zt) }
                for z in [zs + 0.75, sp] { self.q(&f, "Sash", c - hw, c + hw, -0.035, z - t, z + t) }
            }
            if near { self.bx(&f, "Sash", u0 - 0.09, u0 + 0.09, 0.0, 0.07, zs.max(0.62), 3.42, if i == 0 { "bt" } else { "kbt" }) }
        }
        if near { self.bx(&f, "Sash", b - 0.09, b + 0.09, 0.0, 0.07, 0.62, 3.42, "bt") }
        self.bx(&f, "Sash", a - 0.1, b + 0.1, -0.14, 0.16, 3.4, 3.58, if near { "k" } else { "kb" });
        // the curved roof, its ribs over the posts
        for p in prof.windows(2) {
            for q in cut.windows(2) {
                let v = [w.at(q[0], p[0][0], p[0][1]), w.at(q[1], p[0][0], p[0][1]), w.at(q[1], p[1][0], p[1][1]), w.at(q[0], p[1][0], p[1][1])];
                if near { self.glp("Glass", &v) } else { self.m.poly("WinterTop", &v) }
            }
            let mut ribs: Vec<(f64, f64)> = cut.iter().map(|u| (*u, 0.14)).collect();
            if near { for q in cut.windows(2) { let n = ((q[1] - q[0]) / 0.7).round().max(1.0) as usize; for i in 1..n { ribs.push((q[0] + (q[1] - q[0]) * i as f64 / n as f64, 0.06)) } } }
            for (u, t) in ribs { let u = u.max(a + t / 2.0 - 0.012).min(b - t / 2.0 + 0.012); self.bar("Sash", w.at(u, p[0][0], p[0][1] + 0.02), w.at(u, p[1][0], p[1][1] + 0.02), if near { t } else { 0.26 }) }
            if near { self.bar("Sash", w.at(a, p[1][0], p[1][1] + 0.01), w.at(b, p[1][0], p[1][1] + 0.01), 0.06) }
        }
        // its ends
        for (u, right) in [(a, false), (b, true)] {
            let mut e: Vec<V3> = vec![w.at(u, dp, 0.0), w.at(u, 0.0, 0.0)];
            e.extend(prof.iter().rev().map(|p| w.at(u, p[0], p[1])));
            if !right { e.reverse() }
            self.glp("Shop", &e);
            let (e0, l) = if right { Wall::of(w.p(b, dp), w.p(b, 0.0)) } else { Wall::of(w.p(a, 0.0), w.p(a, dp)) };
            self.bx(&e0, "Trim", 0.0, l, -0.1, 0.06, 0.0, 0.62, "kb");
            self.q(&e0, "Sash", 0.0, l, 0.03, 3.3, 3.5);
            let n = (l / 0.8).round().max(1.0) as usize;
            for i in 0..=n { let v = (l * i as f64 / n as f64).max(0.05).min(l - 0.05); self.q(&e0, "Sash", v - 0.05, v + 0.05, 0.025, 0.62, if (i == 0) == right { 3.42 } else if i == 0 || i == n { 4.4 } else { 3.9 }) }
        }
        if door != usize::MAX { for u in [cut[door], cut[door + 1]] { let c = w.p(u, dp + 0.5); self.tub(c) } }
    }
    /// The turret at the pavement: shop windows and a corner door, tall windows, or iron and glass.
    fn turret_foot(&mut self, t: Turret) {
        let (g, near) = (self.lot.ground, self.m.near());
        let p = |a: f64, r: f64| { let a = a.to_radians(); [t.c[0] + a.cos() * r, t.c[1] + a.sin() * r] };
        let shop = g == 2 && t.a != 135.0; // (on a narrow front the turret also closes the back corner: plain windows there)
        for k in -2i32..=2 {
            let a = t.a + 40.0 * k as f64;
            let door = shop && k == 0 && t.a == 315.0;
            if self.m.l == 2 { let (w, l) = Wall::of(p(a - 20.0, t.r * 1.02), p(a + 20.0, t.r * 1.02)); self.q(&w, "Base", 0.0, l, 0.0, 0.0, GH); self.q(&w, "ShopFar", l * 0.2, l * 0.8, 0.05, 0.7, 3.5); if door { self.way_in(&w, l / 2.0, 0.0, 1) } continue }
            let (w, l) = Wall::of(p(a - 11.0, t.r), p(a + 11.0, t.r));
            for (a0, a1) in [(if k == -2 { a - 22.0 } else { a - 11.0 }, a - 11.0), (a + 11.0, a + if k == 2 { 22.0 } else { 29.0 })] { if a1 - a0 > 1.0 { let (v, lv) = Wall::of(p(a0, t.r), p(a1, t.r)); self.solid(&v, 0.0, lv) } }
            let (z0, z1) = if door { (PAVE, 3.4) } else if shop { (0.62, 3.4) } else if g == 3 { (0.55, 3.75) } else { (1.0, 3.7) };
            self.q(&w, "Base", 0.0, l, 0.0, 0.0, z0); self.q(&w, "Base", 0.0, l, 0.0, z1, GH);
            self.reveal(&w, 0.0, l, 0.2, z0, z1);
            if door {
                self.leaves_of(&w, 0.0, l, -0.17, 2.5); self.gl(&w, "Shop", 0.0, l, -0.2, 2.5, z1);
                if near { self.bx(&w, "Door", 0.0, l, -0.2, -0.08, 2.46, 2.58, "klr") }
                self.way_in(&w, l / 2.0, 0.0, 1);
            } else if shop {
                self.gl(&w, "Shop", 0.0, l, -0.2, z0, z1);
                if near { for u in [0.035, l - 0.035] { self.bx(&w, "Door", u - 0.035, u + 0.035, -0.2, -0.12, z0, z1, "kbt") } self.bx(&w, "Door", 0.0, l, -0.2, -0.1, 2.5, 2.6, "klr"); self.goods(&w, 0.1, l - 0.1, -0.2) }
            } else { self.sash(&w, 0.0, l, -0.2, z0, z1, 0.0); if near { self.bx(&w, "Trim", -0.02, l + 0.02, 0.0, 0.1, z0 - 0.14, z0, "k"); self.bx(&w, "Trim", l / 2.0 - 0.13, l / 2.0 + 0.13, 0.0, 0.16, z1 - 0.02, z1 + 0.5, "k") } }
        }
        if !shop { return }
        // an awning round the corner
        let n = self.m.pick(15, 10, 5);
        let (ri, ro) = (B::arc(&t, t.r + 0.04, t.a - 84.0, t.a + 84.0, n), B::arc(&t, t.r + 1.0, t.a - 84.0, t.a + 84.0, n));
        for i in 0..n {
            let m = self.cloth(i);
            self.m.quad(m, at(ro[i], 2.76), at(ro[i + 1], 2.76), at(ri[i + 1], 3.6), at(ri[i], 3.6));
            if self.m.mid() { self.m.quad(m, at(ro[i], 2.54), at(ro[i + 1], 2.54), at(ro[i + 1], 2.76), at(ro[i], 2.76)) }
            if near { self.m.quad(m, at(ri[i], 3.57), at(ri[i + 1], 3.57), at(ro[i + 1], 2.73), at(ro[i], 2.73)); self.m.quad(m, at(ro[i + 1], 2.54), at(ro[i], 2.54), at(ro[i], 2.76), at(ro[i + 1], 2.76)) }
        }
        for (i, e) in [(0, false), (n, true)] { let p = [at(ro[i], 2.76), at(ri[i], 2.76), at(ri[i], 3.6)]; if e { self.m.poly(self.cloth(0), &p) } else { self.m.poly(self.cloth(0), &[p[1], p[0], p[2]]) } }
    }
}
