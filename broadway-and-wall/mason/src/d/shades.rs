//! BRICK BALCONY HOUSE, after Butterfield House, New York, 1962: the good ordinary apartment block. One brick mass from end to
//! end of its lot: a stone foot, brick piers that run up to the cornice, and between them window bays and stacks of
//! balconies in turn, the same from both ends. All of it is one brick: the fronts of the balconies too, under a thin coping of
//! stone, and the ribbed pier that climbs the middle of each stack and parts the balconies of two homes. Shape 1 is the plain block under a tank house, 2 has a set-back top, 3 has balconies that turn the
//! street corner (south east) under a corner tower.
//!
//! What repeats is cheap: brick, piers, jambs, glass, window bars and ribs each run the whole height in one piece; only
//! sills, brick panels and balconies are drawn floor by floor.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};

/// ground floor and upper floors, floor to floor
const GH: f64 = 4.4;
const FL: f64 = 3.1;
/// from the lot line to the brick, and how far balconies stand out of it: south, east, north, west
const IN: [f64; 4] = [0.5, 0.5, 0.4, 0.4];
const OUT: [f64; 4] = [0.6, 0.6, 0.3, 0.3];
/// a balcony's depth behind the brick; the same for window glass, and for the panels under the windows
const DEEP: f64 = 1.25;
const REC: f64 = 0.3;
const PAN: f64 = 0.1;
/// a pier: its width, how far it stands out on the streets and at the back
const PW: f64 = 0.62;
const PR: [f64; 4] = [0.2, 0.2, 0.12, 0.12];
/// a balcony's slab, a window's sill and head over the floor
const SLAB: f64 = 0.22;
/// over a balcony's floor: the kerb at its edge, and the top of its front
const LIP: f64 = 0.05;
const RAIL: f64 = 0.9;
/// how thick the coping of a balcony's front is
const COPE: f64 = 0.1;
const SILL: f64 = 0.72;
const HEAD: f64 = 2.56;
/// the stone foot stands out by
const FOOT: f64 = 0.12;
/// over the top floor's ceiling: the brick frieze, then the cornice, which is the parapet's coping too
const FRIEZE: f64 = 0.95;
const CORN: f64 = 0.36;
const PIN: f64 = 0.36;
const PAVE: f64 = 0.08;
/// the head of every opening at the pavement
const OPEN: f64 = 3.5;

type R4 = [f64; 4];
/// window bay, stack of balconies, the balconies at the street corner
#[derive(Clone, Copy, PartialEq, Debug)]
enum K { W, B, C }
/// One opening of a front from the foot to the crown, a to b along the wall.
#[derive(Clone, Copy, Debug)]
struct Bay { k: K, a: f64, b: f64, strong: bool }
fn bay(k: K, a: f64, b: f64) -> Bay { Bay { k, a, b, strong: false } }
/// A wall's own measures: u along it, o out of it.
#[derive(Clone, Copy)]
struct Wall { a: V2, d: V2, o: V2 }
impl Wall { fn at(&self, u: f64, o: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o, z] } }
#[derive(Clone)]
struct Face { w: Wall, di: usize, l: f64, bays: Vec<Bay> }
/// Floors f0 up to f1 on one rectangle.
#[derive(Clone, Copy, Debug)]
struct Tier { r: R4, f0: i32, f1: i32 }
/// The brick of a tier: floors f0 up to f1, from z0 (the stone foot, or a terrace) to z1; pale stone from za, the attic, up.
#[derive(Clone, Copy)]
struct Shaft { f0: i32, f1: i32, z0: f64, z1: f64, za: f64, foot: bool }

fn inset(r: R4, x: f64, y: f64) -> R4 { [r[0] + x, r[1] + y, r[2] - x, r[3] - y] }
fn wide(r: R4) -> f64 { r[2] - r[0] }
fn deep(r: R4) -> f64 { r[3] - r[1] }
/// side di of a rectangle: 0 south, 1 east, 2 north, 3 west
fn wall(r: R4, di: usize) -> (Wall, f64) {
    let (a, d, o) = match di { 0 => ([r[0], r[1]], [1.0, 0.0], [0.0, -1.0]), 1 => ([r[2], r[1]], [0.0, 1.0], [1.0, 0.0]), 2 => ([r[2], r[3]], [-1.0, 0.0], [0.0, 1.0]), _ => ([r[0], r[3]], [0.0, -1.0], [-1.0, 0.0]) };
    (Wall { a, d, o }, if di % 2 == 0 { wide(r) } else { deep(r) })
}
/// The bays of a front l metres long: groups of windows with a stack of balconies between each two, the same from both
/// ends, two windows at the ends where there is room. The measures give a little, so that they always come out. A front too
/// short for that is one stack, or beside the corner balconies (`calm`) windows only. `below`: how many stacks the front
/// under a set-back one has; it keeps to as many where it can, so that its balconies stand over the others.
fn front(l: f64, calm: bool, below: usize) -> Vec<Bay> {
    const EDGE: f64 = 0.5; // brick at a corner before the first bay
    const STACK: f64 = 1.85; // a stack is as wide as so many window bays
    let glass = |ww: f64| (ww * 0.7).clamp(1.2, 2.7);
    if l < 10.4 {
        if !calm && l >= 7.4 { let e = DEEP + 0.05; return vec![bay(K::B, e, l - e)] }
        let n = ((l - 1.0) / 3.4).round().max(1.0);
        let ww = (l - 2.0 * EDGE).max(0.7 * l) / n;
        return (0..n as i32).map(|q| { let c = l / 2.0 + (q as f64 + 0.5 - n / 2.0) * ww; bay(K::W, c - glass(ww) / 2.0, c + glass(ww) / 2.0) }).collect()
    }
    let mut best = (f64::MAX, 0, 0, 0, 0.0);
    for k in 1..=26 { for e in 1..=2 { for g in 1..=3 {
        if k == 1 && g > 1 { continue }
        let ww = (l - 2.0 * EDGE) / ((2 * e + (k - 1) * g) as f64 + STACK * k as f64);
        let cost = (ww / 3.5).ln().abs() + if e == 1 { 0.04 } else { 0.0 } + if k > 1 { [0.06, 0.0, 0.08][g as usize - 1] } else { 0.0 } + if below > 0 && k != below { 0.3 } else { 0.0 };
        if cost < best.0 { best = (cost, k, e, g, ww) }
    } } }
    let (_, k, e, g, ww) = best;
    let (mut v, mut u) = (vec![], EDGE);
    for q in 0..=k {
        for _ in 0..if q == 0 || q == k { e } else { g } { v.push(bay(K::W, u + (ww - glass(ww)) / 2.0, u + (ww + glass(ww)) / 2.0)); u += ww }
        if q < k { v.push(bay(K::B, u + PW / 2.0, u + STACK * ww - PW / 2.0)); u += STACK * ww }
    }
    v
}

/// Where a front has its doors to the homes: one, and more on a very long one.
fn doors_at(l: f64) -> Vec<f64> { let n = (l / 55.0).round().max(1.0); (0..n as i32).map(|q| l * (q as f64 + 0.5) / n).collect() }
/// A long front would be a bare row of equal bays: its first and last stacks and those over the doors stand between stronger
/// piers under a higher parapet. (Two as near to a door as each other both do, so that the front stays even.)
fn stress(bays: &mut [Bay], l: f64) {
    let at: Vec<usize> = (0..bays.len()).filter(|q| bays[*q].k == K::B).collect();
    if at.len() < 3 { return }
    if at.len() > 4 { bays[at[0]].strong = true; bays[at[at.len() - 1]].strong = true }
    for m in doors_at(l) {
        let far = |b: &Bay| ((b.a + b.b) / 2.0 - m).abs();
        let least = at.iter().map(|q| far(&bays[*q])).fold(f64::MAX, f64::min);
        for q in &at { if far(&bays[*q]) < least + 0.5 { bays[*q].strong = true } }
    }
}
/// where a window's bars stand: a broad pane between two narrow ones, or two halves
fn lights(w: f64) -> &'static [f64] { if w >= 1.9 { &[0.0, 0.27, 0.73, 1.0] } else { &[0.0, 0.5, 1.0] } }

struct S<'a> {
    m: &'a mut Mesh, i: Info, seed: u64, w: f64, d: f64, sh: u8, gr: u8, n: i32,
    /// what the lowest floors stand on
    base: R4,
    /// storeys of the stone foot
    g0: i32,
    /// the balconies at the street corner: how far they reach along both walls
    cw: f64,
    /// How far what repeats is thinned out: 0 not at all; 1 without its small parts, on a large building; 2 the least that
    /// has some depth, on a very large one and in the middle version; 3 nearly flat, in the middle version of a large one.
    thin: u8,
    /// how many doors to the homes there are so far: they come before those of the shops
    ways: usize,
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let n = lot.floors.max(2) as i32;
    let r = [-lot.w / 2.0 + IN[3], -lot.d / 2.0 + IN[0], lot.w / 2.0 - IN[1], lot.d / 2.0 - IN[2]];
    let cells = (wide(r) + deep(r)) / 3.5 * 2.0 * n as f64;
    let size = if cells > 2400.0 { 2 } else if cells > 900.0 { 1 } else { 0 };
    let thin = m.pick(size, if size > 0 { 3 } else { 2 }, 3);
    let mut s = S {
        m, i: Info::default(), seed: (lot.w * 100.0).round() as u64 * 1_000_003 + (lot.d * 100.0).round() as u64 * 7919 + n as u64, w: lot.w, d: lot.d, sh: lot.shape, gr: lot.ground, n, base: r,
        g0: if n >= 26 { 3 } else if n >= 9 { 2 } else { 1 }, cw: if lot.shape == 3 { cl(0.13 * wide(r).min(deep(r)) + 1.6, 2.9, 5.2) } else { 0.0 },
        thin, ways: 0,
    };
    s.m.soft.push("Leaf".into());
    let t = s.tiers(r);
    for (k, q) in t.iter().enumerate() { s.tier(q, t.get(k + 1)) }
    s.ground(&t[0]);
    s.i.pave = PAVE;
    if s.i.trays.is_empty() { s.i.eaves = s.z(n) }
    s.i.foot = crate::Foot { floors: s.g0 as u32, z: s.z(s.g0), each: FL };
    s.i
}

impl<'a> S<'a> {
    fn z(&self, f: i32) -> f64 { if f <= 0 { 0.0 } else { GH + (f - 1) as f64 * FL } }
    /// The lot's own chance, the same at every level of detail: 0 up to 1 for any three numbers.
    fn r(&self, a: i32, b: i32, c: i32) -> f64 {
        let mut h = self.seed ^ (a as i64 as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ (b as i64 as u64).wrapping_mul(0xc2b2_ae3d_27d4_eb4f).rotate_left(21) ^ (c as i64 as u64).wrapping_mul(0x1656_67b1_9e37_79f9).rotate_left(42);
        for k in [0xbf58_476d_1ce4_e5b9u64, 0x94d0_49bb_1331_11eb] { h ^= h >> 30; h = h.wrapping_mul(k) }
        h ^= h >> 31;
        (h >> 11) as f64 / (1u64 << 53) as f64
    }
    // ---------------------------------------------------------------- the massing
    /// The block, and in shape 2 its top a quarter set back all round (twice on a tall one), or at both ends where it is narrow.
    fn tiers(&self, r: R4) -> Vec<Tier> {
        let n = self.n;
        if self.sh != 2 { return vec![Tier { r, f0: 0, f1: n }] }
        let back = |r: R4| {
            let (s, l) = (wide(r).min(deep(r)), wide(r).max(deep(r)));
            if s >= 13.0 { let k = cl(s * 0.11, 2.1, 3.4); inset(r, k, k) } else if s >= 10.5 || l < 13.0 { let k = cl(s * 0.13, 1.1, 1.6); inset(r, k, k) } else if wide(r) > deep(r) { inset(r, 2.6, 0.0) } else { inset(r, 0.0, 2.6) }
        };
        let top = ((n as f64 * 0.25).round() as i32).max(1);
        let (h, a) = (n - top, back(r));
        let mut v = vec![Tier { r, f0: 0, f1: h }];
        let b = back(a);
        if n >= 15 && wide(b).min(deep(b)) >= 7.5 { let q = n - (top as f64 * 0.42).round() as i32; v.push(Tier { r: a, f0: h, f1: q }); v.push(Tier { r: b, f0: q, f1: n }) } else { v.push(Tier { r: a, f0: h, f1: n }) }
        v
    }
    /// The four fronts of a tier. The street corner's balconies take the end of the south front and the start of the east one.
    fn face(&self, t: &Tier, di: usize) -> Face {
        let ((w, l), c) = (wall(t.r, di), self.cw);
        let below = if t.f0 > 0 { front(wall(self.base, di).1, false, 0).iter().filter(|b| b.k == K::B).count() } else { 0 };
        let mut bays = front(if di < 2 { l - c } else { l }, c > 0.0 && di < 2, below);
        stress(&mut bays, if di < 2 { l - c } else { l });
        if c > 0.0 && di == 0 { bays.push(bay(K::C, l - c, l)) }
        if c > 0.0 && di == 1 { for b in &mut bays { b.a += c; b.b += c } bays.insert(0, bay(K::C, 0.0, c)) }
        Face { w, di, l, bays }
    }
    fn tier(&mut self, t: &Tier, over: Option<&Tier>) {
        let foot = t.f0 == 0;
        let f0 = if foot { self.g0 } else { t.f0 };
        // the attic: the top storey, the two top ones on a tall block, none on a low one
        let k = if t.f1 - f0 >= 12 { 2 } else { 1 };
        let za = if t.f1 - f0 < 2 + k { f64::INFINITY } else { self.z(t.f1 - k) };
        let sh = Shaft { f0, f1: t.f1, z0: if foot { self.z(f0) - SLAB } else { self.z(f0) }, z1: self.z(t.f1) - SLAB, za, foot };
        for di in 0..4 { let f = self.face(t, di); self.side(&f, &sh); self.crown(&f, &sh) }
        if self.cw > 0.0 { self.corner(t, &sh) }
        self.hoop(t.r, [0.58, 0.58, 0.38, 0.38], PIN, sh.z1 + SLAB + FRIEZE, sh.z1 + SLAB + FRIEZE + CORN, "Trim", if self.m.l < 2 { "ftkd" } else { "ft" });
        self.roof(t, over);
        self.i.area += wide(t.r) * deep(t.r) * (t.f1 - t.f0) as f64;
    }
    // ---------------------------------------------------------------- drawing on a wall
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, w.at((u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [w.d[0], w.d[1], 0.0], [-w.o[0], -w.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    /// a flat piece of the wall, o out of it
    #[allow(clippy::too_many_arguments)]
    fn q(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        if u1 - u0 < 1e-3 || z1 - z0 < 1e-3 { return }
        self.m.quad(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1))
    }
    /// the same seen from behind
    #[allow(clippy::too_many_arguments)]
    fn rear(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) { self.m.quad(mat, w.at(u1, o, z0), w.at(u0, o, z0), w.at(u0, o, z1), w.at(u1, o, z1)) }
    /// named faces of a box whatever its size: front, back, left, right, top, down
    #[allow(clippy::too_many_arguments)]
    fn skin(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, faces: &str) {
        if u1 - u0 < 1e-3 { return }
        for f in faces.chars() { match f {
            'f' => self.q(w, mat, u0, u1, o1, z0, z1),
            'k' => self.rear(w, mat, u0, u1, o0, z0, z1),
            'l' => self.m.quad(mat, w.at(u0, o0, z0), w.at(u0, o1, z0), w.at(u0, o1, z1), w.at(u0, o0, z1)),
            'r' => self.m.quad(mat, w.at(u1, o1, z0), w.at(u1, o0, z0), w.at(u1, o0, z1), w.at(u1, o1, z1)),
            't' => self.m.quad(mat, w.at(u0, o1, z1), w.at(u1, o1, z1), w.at(u1, o0, z1), w.at(u0, o0, z1)),
            _ => self.m.quad(mat, w.at(u0, o0, z0), w.at(u1, o0, z0), w.at(u1, o1, z0), w.at(u0, o1, z0)),
        } }
    }
    /// the two sides of an opening, from o1 in front to o0 behind
    #[allow(clippy::too_many_arguments)]
    fn cheeks(&mut self, w: &Wall, mat: &str, a: f64, b: f64, o0: f64, o1: f64, z0: f64, z1: f64) {
        self.m.quad(mat, w.at(a, o1, z0), w.at(a, o0, z0), w.at(a, o0, z1), w.at(a, o1, z1));
        self.m.quad(mat, w.at(b, o0, z0), w.at(b, o1, z0), w.at(b, o1, z1), w.at(b, o0, z1));
    }
    /// Glass over any number of floors. The game draws a line at each of its own floors (3.55 m) and a bar at each of its own
    /// panes (1.5 m): its measures put the lines on our floors, behind a panel or a slab, and the bars on ours. `key` gives
    /// each window its own blinds (the coating goes by the fraction of 0.137 times the height, so that stays one).
    #[allow(clippy::too_many_arguments)]
    fn gl(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64, panes: f64, key: i32) {
        if u1 - u0 < 1e-3 || z1 - z0 < 1e-3 { return }
        let v = |z: f64| if z < GH { 0.4 + z / GH * 3.1 } else { 3.55 * (1.0 + (z - GH) / FL) };
        let (k, h) = (1.5 * panes, 3.55 * (self.n + 3) as f64 + key.rem_euclid(9) as f64 / 0.137);
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[0.0, v(z0)], [k, v(z0)], [k, v(z1)], [0.0, v(z1)]], [k, h])
    }
    fn flat(&mut self, mat: &str, r: R4, z: f64) {
        if wide(r) < 1e-3 || deep(r) < 1e-3 { return }
        self.m.quad(mat, [r[0], r[1], z], [r[2], r[1], z], [r[2], r[3], z], [r[0], r[3], z])
    }
    // ---------------------------------------------------------------- the walls above the foot
    /// what runs up the wall: brick, and pale stone from the attic to `top`
    fn up(&mut self, sh: &Shaft, top: f64, mut f: impl FnMut(&mut Self, &str, f64, f64)) {
        f(self, "Brick", sh.z0, sh.za.min(top));
        if sh.za < top { f(self, "Attic", sh.za, top) }
    }
    /// One front from the foot to the crown: brick, windows, balconies, piers and level bands.
    fn side(&mut self, f: &Face, sh: &Shaft) {
        let (w, l, di) = (f.w, f.l, f.di);
        let mut cur = 0.0;
        if self.m.l < 2 { for b in &f.bays { self.up(sh, sh.z1, |s, m, p, q| s.q(&w, m, cur, b.a, 0.0, p, q)); cur = b.b } }
        self.up(sh, sh.z1, |s, m, p, q| s.q(&w, m, cur, l, 0.0, p, q));
        if self.m.l == 2 { self.far_windows(f, sh) }
        for (q, b) in f.bays.iter().enumerate() { match b.k { K::W => if self.m.l < 2 { self.windows(&w, di, *b, sh, q as i32) }, K::B => self.stack(&w, di, *b, sh, q as i32), K::C => {} } }
        // piers beside every stack and at the corners, where the south and north ones cover the ends of the others
        let (pr, zc) = (PR[di], sh.z1 + SLAB + FRIEZE);
        let round = match di { 0 => [PR[3], PR[1]], 2 => [PR[1], PR[3]], _ => [0.0; 2] };
        let mut at: Vec<(f64, f64, bool)> = f.bays.iter().filter(|b| b.k != K::W).flat_map(|b| [(b.a - PW, b.a, b.strong), (b.b, b.b + PW, b.strong)]).filter(|p| p.0 > 0.05 && p.1 < l - 0.05).collect();
        if f.bays[0].k != K::C { at.push((-round[0], PW, false)) }
        if f.bays[f.bays.len() - 1].k != K::C { at.push((l - PW, l + round[1], false)) }
        for (a, b, strong) in at {
            let faces = if self.m.l == 2 && a > 0.0 && b < l { "f" } else { "flr" }; // (at a corner the side closes the gap)
            let pr = if strong { pr + 0.16 } else { pr };
            self.up(sh, zc, |s, m, p, q| s.skin(&w, m, a, b, 0.0, pr, p, q, faces));
        }
        // the string course under the attic, and on a tall shaft one more every nine floors or so
        let top = if sh.za < sh.z1 { self.band(f, sh.za - 0.24, sh.za + 0.1, 0.32); sh.f1 - 2 } else { sh.f1 };
        let k = ((top - sh.f0) as f64 / 9.0).round() as i32;
        for q in 1..k { let z = self.z(sh.f0 + ((top - sh.f0) as f64 * q as f64 / k as f64).round() as i32); self.band(f, z - 0.2, z + 0.06, 0.3) }
    }
    /// a level band along a front, broken at its balconies; it goes round the corners that are of brick
    fn band(&mut self, f: &Face, z0: f64, z1: f64, out: f64) {
        let by = if f.di % 2 == 0 { out } else { 0.0 };
        let end = f.l + if f.bays[f.bays.len() - 1].k == K::C { 0.0 } else { by };
        let mut cur = -by;
        for b in f.bays.iter().filter(|b| b.k != K::W).chain(std::iter::once(&bay(K::B, end, 0.0))) {
            if b.a - cur > 0.05 { self.skin(&f.w, "Trim", cur, b.a, 0.0, out, z0, z1, self.m.pick("ftdlr", "ftlr", "f")) }
            cur = b.b
        }
    }
    /// The windows from afar: a strip of glass up each bay, and at each floor one band of brick across all that stand together.
    fn far_windows(&mut self, f: &Face, sh: &Shaft) {
        let w = f.w;
        for run in f.bays.split(|b| b.k != K::W).filter(|r| !r.is_empty()) {
            for b in run { self.q(&w, "Glass~", b.a, b.b, 0.03, sh.z0, sh.z1) }
            let (a, b) = (run[0].a - 0.02, run[run.len() - 1].b + 0.02);
            for f in sh.f0..=sh.f1 {
                let (p, q) = (if f == sh.f0 { sh.z0 } else { self.z(f - 1) + HEAD }, if f == sh.f1 { sh.z1 } else { self.z(f) + SILL });
                self.q(&w, if self.z(f) > sh.za - 0.1 { "Attic" } else { "Panel" }, a, b, 0.05, p, q);
                if f < sh.f1 { self.q(&w, "Trim", a, b, 0.07, q - 0.2, q) } // the sills
            }
        }
    }
    /// A column of windows: glass and bars run behind it in one piece; at each floor a sill and a panel of brick lie before them.
    fn windows(&mut self, w: &Wall, di: usize, b: Bay, sh: &Shaft, key: i32) {
        let (a, b, thin) = (b.a, b.b, self.thin);
        self.up(sh, sh.z1, |s, m, p, q| s.cheeks(w, m, a, b, -REC, 0.0, p, q));
        self.skin(w, if sh.za < sh.z1 { "Attic" } else { "Brick" }, a, b, -REC, 0.0, sh.z1, sh.z1, "d");
        let u: Vec<f64> = lights(b - a).iter().map(|k| a + (b - a) * k).collect();
        if thin > 1 { self.gl(w, "Glass", a, b, -REC, sh.z0, sh.z1, 3.0, key) } else { for p in u.windows(2) { self.gl(w, "Glass", p[0], p[1], -REC, sh.z0, sh.z1, 1.0, key) } }
        for f in sh.f0..=sh.f1 { // the panel from one window's head to the next one's sill
            let (p, q) = (if f == sh.f0 { sh.z0 } else { self.z(f - 1) + HEAD }, if f == sh.f1 { sh.z1 } else { self.z(f) + SILL });
            let mat = if self.z(f) > sh.za - 0.1 { "Attic" } else if thin > 2 { "Panel~" } else { "Panel" };
            if (self.z(f) - sh.za).abs() < 0.1 { self.q(w, "Panel", a, b, -PAN, p, sh.za); self.q(w, mat, a, b, -PAN, sh.za, q) } else { self.q(w, mat, a, b, -PAN, p, q) }
            if thin < 2 && f > sh.f0 { self.skin(w, mat, a, b, -REC, -PAN, p, p, "d") }
            if f == sh.f1 || thin > 2 { continue }
            if thin > 1 { self.skin(w, "Trim", a, b, -PAN, 0.06, q - 0.12, q, if self.m.l == 1 { "ft" } else { "f" }); continue }
            self.skin(w, "Trim", a - 0.07, b + 0.07, -REC, 0.07, q - 0.12, q, if thin > 0 { "ft" } else { "ftdlr" });
            if thin > 0 { continue }
            // a lintel of upright bricks, the frame's head and foot, the sashes' rails, and the sleeve of the air conditioner
            if f > sh.f0 { self.q(w, if mat == "Attic" { mat } else { "Lintel" }, a, b, 0.012 - PAN, p, p + 0.21) }
            let h = self.z(f) + HEAD;
            self.q(w, "Frame", a, b, 0.07 - REC, h - 0.07, h);
            self.skin(w, "Frame", a, b, -REC, 0.07 - REC, q, q + 0.07, "ft");
            if u.len() == 4 { for p in [(u[0], u[1]), (u[2], u[3])] { self.q(w, "Frame", p.0, p.1, 0.05 - REC, (q + h) / 2.0 - 0.03, (q + h) / 2.0 + 0.03) } }
            if di < 2 { let c = (a + b) / 2.0; self.skin(w, "Grille", c - 0.33, c + 0.33, -PAN, 0.03 - PAN, q - 0.58, q - 0.2, "ft") }
        }
        // (the middle version leaves the level bars out: its upright ones are broader for it)
        let (h, faces) = if thin > 1 { (0.07, "f") } else { (0.035, "flr") };
        for u in u { let u = cl(u, a + h, b - h); self.skin(w, "Frame", u - h, u + h, -REC, 0.07 - REC, sh.z0, sh.z1, faces) }
    }
    /// what a balcony's front is of at height z: the wall it hangs on
    fn front(&self, sh: &Shaft, z: f64) -> &'static str { if z > sh.za - 0.1 { "Attic" } else { "Brick" } }
    /// a balcony's front from afar: brick, and the coping as broad as the sills are there
    fn far_front(&mut self, w: &Wall, mat: &str, a: f64, b: f64, z: f64, out: f64) {
        self.q(w, mat, a, b, out, z - SLAB, z + RAIL - 0.04);
        self.q(w, "Trim", a, b, out, z + RAIL - 0.04, z + RAIL + COPE);
        if self.m.l == 2 { self.skin(w, mat, a, b, 0.0, out, z, z + RAIL + COPE, "t") }
    }
    /// A stack of balconies between two piers: one recess the whole height with glass between brick at the back, a slab and a
    /// front at each floor, and the ribbed pier up its middle as far as the attic, where the top balcony lies open.
    fn stack(&mut self, w: &Wall, di: usize, b: Bay, sh: &Shaft, key: i32) {
        let (a, b, l, out) = (b.a, b.b, self.m.l, OUT[di]);
        let (m, rh, zr) = ((a + b) / 2.0, cl((b - a) * 0.08, 0.32, 0.55), sh.za.min(sh.z1)); // the middle pier: its middle, half its width, its top
        self.i.area -= (b - a) * DEEP * (sh.f1 - sh.f0) as f64;
        let floors = if sh.foot { sh.f0 } else { sh.f0 + 1 }..sh.f1; // (a terrace lies before the first floor of an upper tier)
        if l == 2 {
            self.q(w, "Deep~", a, b, 0.04, sh.z0, sh.za.min(sh.z1));
            if sh.za < sh.z1 { self.q(w, "Glass~", a, b, 0.04, sh.za, sh.z1) }
            for f in floors { let z = self.z(f); let mat = self.front(sh, z); self.far_front(w, mat, a, b, z, out) }
            return self.q(w, "Brick", m - rh, m + rh, out + 0.05, sh.z0, zr)
        }
        self.up(sh, sh.z1, |s, m, p, q| s.cheeks(w, m, a, b, -DEEP, 0.0, p, q));
        self.skin(w, "Ceiling", a, b, -DEEP, 0.0, sh.z1, sh.z1, "d");
        self.gl(w, "Glass", a, b, -DEEP, sh.z0, sh.z1, 6.0, key);
        self.up(sh, sh.z1, |s, mat, y, z| s.q(w, mat, m - rh * 0.8, m + rh * 0.8, 0.05 - DEEP, y, z));
        // the wall at the back is brick beside and over the glass
        let e = cl((b - a) * 0.1, 0.3, 0.6);
        for (p, q) in [(a, a + e), (b - e, b)] { self.up(sh, sh.z1, |s, mat, y, z| s.q(w, mat, p, q, 0.1 - DEEP, y, z)) }
        if self.thin < 2 { for f in sh.f0..sh.f1 { let z = self.z(f); self.q(w, if z > sh.za - 0.1 { "Attic" } else { "Brick" }, a, b, 0.12 - DEEP, z + HEAD, z + FL - SLAB) } }
        for f in floors {
            let z = self.z(f);
            let mat = self.front(sh, z);
            self.skin(w, "Deck", a, b, -DEEP, out, z + LIP, z + LIP, "t");
            if self.thin > 1 {
                if self.thin > 2 { self.far_front(w, mat, a, b, z, out) } else { self.q(w, mat, a, b, out, z - SLAB, z + LIP); self.balustrade(w, mat, a, b, z, out, self.m.pick("f", "ft", "f")) }
                self.skin(w, mat, a, b, 0.0, out, z - SLAB, z + RAIL, "lr");
                if l == 0 && di < 2 { self.skin(w, "Panel", a, b, -DEEP, out, z - SLAB, z - SLAB, "d") } // (one looks up at it from the street)
                continue
            }
            self.skin(w, mat, a, b, 0.0, out, z - SLAB, z + LIP, "flr");
            self.skin(w, "Panel", a, b, -DEEP, out, z - SLAB, z - SLAB, "d");
            if z > sh.za - 0.1 { self.balustrade(w, mat, a, b, z, out, "ftlr") } else { self.balustrade(w, mat, a, m - rh, z, out, "ftl"); self.balustrade(w, mat, m + rh, b, z, out, "ftr") }
            for (p, q) in [(a, a + 0.09), (b - 0.09, b)] { self.skin(w, mat, p, q, 0.0, out - 0.13, z + LIP, z + RAIL, "lrt") }
        }
        // the wall between two homes, and before it the pier: ribs of brick on brick, so that it stays one calm line from afar
        self.skin(w, "Brick", m - 0.07, m + 0.07, -DEEP, out - 0.1, sh.z0, zr, "flr");
        self.skin(w, "Brick", m - rh, m + rh, out - 0.13, out + 0.02, sh.z0, zr, self.m.pick("fklrt", "flrt", "f"));
        for q in 0..=6 { let u = cl(a + (b - a) * q as f64 / 6.0, a + 0.04, b - 0.04); if (u - m).abs() > rh * 0.8 { self.skin(w, "Frame", u - 0.04, u + 0.04, -DEEP, 0.08 - DEEP, sh.z0, sh.z1, if self.thin > 1 { "f" } else { "flr" }) } }
        if l == 1 { return }
        let k = (2.0 * rh / 0.21).round().max(3.0) as i32;
        for q in 0..k { let u = m - rh + 2.0 * rh * (q as f64 + 0.5) / k as f64; self.skin(w, "Brick", u - 0.06, u + 0.06, out + 0.02, out + 0.09, sh.z0, zr, if self.thin > 0 { "f" } else { "flrt" }) }
    }
    /// The front of a balcony, a hand behind the edge of its slab: a parapet of brick and a thin coping of stone, level with the sills.
    #[allow(clippy::too_many_arguments)]
    fn balustrade(&mut self, w: &Wall, mat: &str, a: f64, b: f64, z: f64, out: f64, faces: &str) {
        self.skin(w, mat, a, b, out - 0.13, out - 0.04, z + LIP, z + RAIL, faces);
        self.skin(w, "Trim", a, b, out - 0.16, out + 0.01, z + RAIL, z + RAIL + COPE, if self.thin < 1 { "ftklr" } else { "ft" });
    }
    /// The balconies that turn the street corner: slabs in the form of an L, glass walls behind, one pier at the corner.
    fn corner(&mut self, t: &Tier, sh: &Shaft) {
        let (c, l, out) = (self.cw, self.m.l, OUT[0]);
        let (x1, y0) = (t.r[2], t.r[1]);
        let ((s, sl), (e, _)) = (wall(t.r, 0), wall(t.r, 1));
        let g = DEEP.min(c - 1.2);
        if l == 2 { self.q(&s, "Deep~", sl - c, sl, 0.04, sh.z0, sh.z1); self.q(&e, "Deep~", 0.0, c, 0.04, sh.z0, sh.z1) } else { self.nook(t.r, c, g, 0.0, sh.z0, sh.z1, "Glass") }
        let ring = |o: f64, i: f64| vec![[x1 - c, y0 - o], [x1 + o, y0 - o], [x1 + o, y0 + c], [x1 - i, y0 + c], [x1 - i, y0 + i], [x1 - c, y0 + i]];
        let lay = |m: &mut Mesh, mat: &str, z: f64, up: bool| { let mut p: Vec<V3> = ring(out, g).iter().map(|p| at(*p, z)).collect(); if !up { p.reverse() } m.poly(mat, &p) };
        for f in sh.f0..t.f1 {
            let z = self.z(f);
            let mat = self.front(sh, z);
            for (w, a, b) in [(&s, sl - c, sl + out), (&e, -out, c)] {
                if l == 2 { self.far_front(w, mat, a, b, z, out); continue }
                self.q(w, mat, a, b, out, z - SLAB, z + LIP);
                let (p, q) = if w.d[0] > 0.5 { (a, b - 0.04) } else { (a + 0.04, b) }; // the two fronts meet over the kerb
                self.balustrade(w, mat, p, q, z, out, "ft");
            }
            if l == 2 { continue }
            for (w, a, b, side) in [(&s, sl - c, sl - c + 0.09, "lrt"), (&e, c - 0.09, c, "rlt")] {
                self.skin(w, mat, a, b, 0.0, out, z - SLAB, z + LIP, &side[..1]);
                self.skin(w, mat, a, b, 0.0, out - 0.04, z + LIP, z + RAIL, if l == 0 { side } else { &side[..1] })
            }
            lay(self.m, "Deck", z + LIP, true);
            if l == 0 { lay(self.m, "Panel", z - SLAB, false) }
        }
        self.up(sh, sh.z1, |s, m, p, q| s.m.prism(m, &rect(x1 - 0.56, y0, x1, y0 + 0.56), p, q, None, None));
    }
    /// The inside of a recess that turns the street corner, c along both walls and g deep: its two sides, glass and ceiling.
    #[allow(clippy::too_many_arguments)]
    fn nook(&mut self, r: R4, c: f64, g: f64, o: f64, z0: f64, z1: f64, glass: &str) {
        let side = if o > 0.0 { "Stone" } else { "Brick" };
        let ((s, l), (e, _)) = (wall(r, 0), wall(r, 1));
        self.m.quad(side, s.at(l - c, o, z0), s.at(l - c, -g, z0), s.at(l - c, -g, z1), s.at(l - c, o, z1));
        self.m.quad(side, e.at(c, -g, z0), e.at(c, o, z0), e.at(c, o, z1), e.at(c, -g, z1));
        self.gl(&s, glass, l - c, l - g, -g, z0, z1, 3.0, 5);
        self.gl(&e, glass, g, c, -g, z0, z1, 3.0, 6);
        self.flat_down("Ceiling", [r[2] - c, r[1] - o, r[2] + o, r[1] + c], z1);
        if self.m.l == 0 { for (w, a, b) in [(&s, l - c, l - g), (&e, g, c)] { for q in 0..=3 { let u = cl(a + (b - a) * q as f64 / 3.0, a + 0.04, b - 0.04); self.skin(w, "Frame", u - 0.04, u + 0.04, -g, 0.08 - g, z0, z1, "flr") } } }
    }
    fn flat_down(&mut self, mat: &str, r: R4, z: f64) { self.m.quad(mat, [r[0], r[3], z], [r[2], r[3], z], [r[2], r[1], z], [r[0], r[1], z]) }
    // ---------------------------------------------------------------- the crown and the roofs
    /// A hoop round a rectangle, `out` before each side and `inn` behind it: south and north run through, east and west fit between.
    #[allow(clippy::too_many_arguments)]
    fn hoop(&mut self, r: R4, out: [f64; 4], inn: f64, z0: f64, z1: f64, mat: &str, faces: &str) {
        for di in 0..4 {
            let (w, l) = wall(r, di);
            let (a, b, f) = if di % 2 == 0 { (-out[if di == 0 { 3 } else { 1 }], l + out[if di == 0 { 1 } else { 3 }], format!("{faces}lr")) } else { (inn, l - inn, faces.to_string()) };
            self.skin(&w, mat, a, b, -inn, out[di], z0, z1, &f);
        }
    }
    /// Over the top floor of one front: the frieze, which is the parapet too, and brackets under the cornice (`tier` draws it).
    fn crown(&mut self, f: &Face, sh: &Shaft) {
        let (w, l, z, zf) = (f.w, self.m.l, sh.z1 + SLAB, sh.z1 + SLAB + FRIEZE);
        self.q(&w, if sh.za < z { "Attic" } else { "Brick" }, 0.0, f.l, 0.0, sh.z1, zf);
        self.rear(&w, "Brick", 0.0, f.l, 0.04 - PIN, z, if l < 2 { zf } else { zf + CORN });
        if l > 0 || self.thin > 0 && f.di > 1 || self.thin > 1 && !sh.foot { return }
        let k = (f.l / if self.thin > 0 { 1.6 } else { 0.92 }).round() as i32;
        for q in 0..=k { let u = 0.16 + (f.l - 0.32) * q as f64 / k as f64; self.skin(&w, "Trim", u - 0.11, u + 0.11, 0.0, PR[f.di] + 0.2, zf - 0.34, zf, "flrd") }
    }
    fn roof(&mut self, t: &Tier, over: Option<&Tier>) {
        let z = self.z(t.f1) + 0.05;
        self.flat("Roof", t.r, z);
        let r = inset(t.r, PIN + 0.04, PIN + 0.04);
        if let Some(o) = over { return self.terrace(r, o.r, z) }
        let (w, d) = (wide(r), deep(r));
        let h = if self.n >= 18 { 6.6 } else if self.n >= 8 { 4.9 } else { 3.9 };
        let mut free = r;
        if self.sh == 1 {
            // at the back, in the middle; on a shallow lot at the far end, so that the roof stays whole
            if d < 14.5 && w > d + 5.0 { let q = [r[0] + 0.5, r[1] + d * 0.16, r[0] + 0.5 + cl(w * 0.14, 4.2, 7.5), r[3] - d * 0.16]; self.house(q, z, h, false); free[0] = q[2] + 0.4 } else { let (a, b, c) = (cl(w * 0.3, 3.4, 12.0) / 2.0, cl(d * 0.2, 3.2, 8.0), (r[0] + r[2]) / 2.0); let q = [c - a, r[3] - 0.6 - b, c + a, r[3] - 0.6]; self.house(q, z, h, false); free[3] = q[1] - 0.4 }
        }
        if self.sh == 3 {
            let s = self.cw + PW;
            self.house([t.r[2] - s, t.r[1], t.r[2], t.r[1] + s], z, h, true);
            let (a, b) = ([r[0], r[1], t.r[2] - s - 0.5, r[3]], [r[0], t.r[1] + s + 0.5, r[2], r[3]]);
            free = if wide(a) * deep(a) * if wide(a).min(deep(a)) < 9.0 { 0.2 } else { 1.0 } > wide(b) * deep(b) * if wide(b).min(deep(b)) < 9.0 { 0.2 } else { 1.0 } { a } else { b };
        }
        if wide(free).min(deep(free)) >= 9.0 { self.i.trays.push(Tray { x0: free[0], y0: free[1], x1: free[2], y1: free[3], z }) }
    }
    /// A set-back roof: paving, and on the two streets low box hedges in troughs behind the parapet.
    fn terrace(&mut self, r: R4, up: R4, z: f64) {
        self.flat("Deck", r, z + 0.02);
        if self.m.l == 2 { return }
        for di in 0..2 {
            let ((w, l), gap) = (wall(r, di), if di == 0 { up[1] - r[1] } else { r[2] - up[2] });
            if gap < 1.4 { continue }
            let k = (l / cl(l / 8.0, 7.0, 14.0)).round().max(1.0) as i32; // (wider apart on a long side)
            for q in 0..k { let u = l * (q as f64 + 0.5) / k as f64; self.skin(&w, "Plinth", u - 1.1, u + 1.1, -0.6, -0.08, z, z + 0.5, "tklr"); self.skin(&w, "Leaf", u - 1.02, u + 1.02, -0.54, -0.12, z + 0.5, z + 1.0, "tklrf") }
        }
    }
    /// The house of the lifts and the water tank: brick piers with bronze louvres between them under a small cornice. At
    /// the street corner it stands flush with both fronts and has a low copper roof.
    fn house(&mut self, r: R4, z: f64, h: f64, corner: bool) {
        let (l, z1) = (self.m.l, z + h);
        for di in 0..4 {
            let (w, len) = wall(r, di);
            let z0 = if corner && di < 2 { z + FRIEZE + CORN } else { z };
            let n = ((len - 0.8) / 2.3).round().max(1.0);
            let step = (len - 0.8) / n;
            let holes: Vec<[f64; 4]> = (0..n as i32).map(|q| { let c = 0.4 + step * (q as f64 + 0.5); [c - step * 0.36, c + step * 0.36, z0.max(z + FRIEZE + CORN) + 0.45, z1 - 0.7] }).collect();
            self.pierced(&w, "Brick", 0.0, len, 0.0, z0, z1, &holes);
            for h in holes {
                if l == 2 { self.q(&w, "Bronze", h[0], h[1], 0.03, h[2], h[3]); continue }
                self.cheeks(&w, "Brick", h[0], h[1], -0.25, 0.0, h[2], h[3]);
                self.skin(&w, "Brick", h[0], h[1], -0.25, 0.0, h[3], h[3], "d");
                self.q(&w, "Bronze", h[0], h[1], -0.25, h[2], h[3]);
                self.skin(&w, "Trim", h[0] - 0.08, h[1] + 0.08, -0.25, 0.08, h[2] - 0.14, h[2], "ftlr");
                if l == 0 { let k = ((h[3] - h[2]) / 0.32).round() as i32; for q in 0..k { let z = h[2] + (h[3] - h[2]) * (q as f64 + 0.35) / k as f64; self.m.quad("Bronze", w.at(h[0], -0.04, z), w.at(h[1], -0.04, z), w.at(h[1], -0.22, z + 0.2), w.at(h[0], -0.22, z + 0.2)) } }
            }
        }
        self.hoop(r, [if corner { 0.42 } else { 0.24 }; 4], 0.3, z1, z1 + 0.3, "Trim", if l < 2 { "ftkd" } else { "ft" });
        if !corner { return self.flat("Roof", r, z1 + 0.05) }
        let (e, c, zt) = (inset(r, -0.2, -0.2), [(r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0], z1 + 0.3);
        let p = rect(e[0], e[1], e[2], e[3]);
        for q in 0..4 { self.m.poly("Copper", &[at(p[q], zt), at(p[(q + 1) % 4], zt), at(c, zt + wide(r) * 0.3)]) }
    }
    // ---------------------------------------------------------------- the stone foot
    /// A wall with holes in it (a, b, from, to), given from left to right.
    #[allow(clippy::too_many_arguments)]
    fn pierced(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64, holes: &[[f64; 4]]) {
        let mut cur = u0;
        if self.m.l == 2 { return self.q(w, mat, u0, u1, o, z0, z1) } // (from afar a hole is a dark piece on the wall)
        for h in holes {
            self.q(w, mat, cur, h[0], o, z0, z1);
            self.q(w, mat, h[0], h[1], o, z0, h[2].max(z0));
            self.q(w, mat, h[0], h[1], o, h[3].min(z1), z1);
            cur = h[1];
        }
        self.q(w, mat, cur, u1, o, z0, z1)
    }
    /// The openings of a front at the pavement: two windows side by side share one, a stack of balconies has its own.
    fn spans(f: &Face) -> Vec<(f64, f64, K)> {
        let (mut v, mut q) = (vec![], 0);
        while q < f.bays.len() {
            let run = f.bays[q..].iter().take_while(|b| b.k == K::W).count();
            let n = if run == 2 { 2 } else { 1 };
            let (b, e) = (f.bays[q], f.bays[q + n - 1]);
            let more = if b.k == K::W { 0.22 } else { 0.0 };
            v.push((b.a - more, e.b + more, b.k));
            q += n;
        }
        v
    }
    /// Which openings of the south front lead to the homes: the one nearest each door's place; of several doors each under a stack.
    fn homes(&self, f: &Face, v: &[(f64, f64, K)]) -> Vec<usize> {
        if f.di > 0 { return vec![] }
        let places = doors_at(f.l - self.cw);
        let off = |s: &(f64, f64, K), m: f64| ((s.0 + s.1) / 2.0 - m).abs() + if s.2 == K::C { 1e3 } else if places.len() > 1 && s.2 == K::W { 1e2 } else { 0.0 };
        places.iter().filter_map(|m| (0..v.len()).min_by(|i, j| off(&v[*i], *m).total_cmp(&off(&v[*j], *m)))).collect()
    }
    fn ground(&mut self, t: &Tier) {
        let lot = [-self.w / 2.0, -self.d / 2.0, self.w / 2.0, self.d / 2.0];
        self.flat("Pave", lot, PAVE);
        if self.m.l == 0 { for di in 0..4 { let (w, l) = wall(lot, di); self.q(&w, "Pave", 0.0, l, 0.0, 0.0, PAVE) } }
        let zb = self.z(self.g0) - SLAB;
        if self.gr == 3 { self.walk(t) }
        for di in 0..4 { let f = self.face(t, di); self.foot(&f, zb) }
        if self.cw > 0.0 && self.gr != 3 { self.porch(t) }
        let faces = self.m.pick("ftd", "ft", "ft");
        self.hoop(t.r, [0.36; 4], 0.0, zb - 0.34, zb, "Trim", faces);
        if self.g0 > 1 { self.hoop(t.r, [0.22; 4], 0.0, GH - 0.42, GH - 0.18, "Trim", faces) }
    }
    /// The corner under the balconies: a stone post, glass on both sides behind it, a door, and a sign over each opening.
    fn porch(&mut self, t: &Tier) {
        let (c, g, (x, y)) = (self.cw - 0.3, (self.cw - 1.3).min(1.5), (t.r[2] + FOOT, t.r[1] - FOOT));
        let near = self.m.l < 2;
        if near { self.nook(t.r, c, g, FOOT, PAVE, OPEN, "Shop"); self.m.prism("Stone", &rect(x - 0.7, y, x, y + 0.7), 0.0, OPEN, None, None) }
        for di in 0..2 {
            let (w, l) = wall(t.r, di);
            let (a, b, m) = if di == 0 { (l - c, l - g, l - c / 2.0 - 0.3) } else { (g, c, c / 2.0 + 0.3) };
            if self.gr == 2 { self.board(&w, m, self.over(), c - 1.3, 0.36, FOOT + 0.04) }
            if di == 0 { self.way(&w, (a + b) / 2.0, -g, false) }
            if !near { continue }
            self.skin(&w, "Plinth", a, b, -g, 0.1 - g, 0.0, 0.42, "ft");
            if di == 0 { self.doors(&w, (a + b) / 2.0, 0.5, 0.03 - g, PAVE, 2.5, false) }
        }
    }
    /// the middle of the stone between the openings at the pavement and the band over them
    fn over(&self) -> f64 { (OPEN + if self.g0 > 1 { GH - 0.42 } else { GH - SLAB - 0.34 }) / 2.0 }
    /// The stone of one front: what opens at the pavement, and the windows of the floors over it.
    fn foot(&mut self, f: &Face, zb: f64) {
        let (w, l, di, lv) = (f.w, f.l, f.di, self.m.l);
        let (u0, u1) = (-FOOT, l + FOOT);
        let street = di < 2;
        // the windows of a floor: one under each bay, two under a stack
        let panes: Vec<(f64, f64)> = f.bays.iter().flat_map(|b| match b.k {
            K::W => vec![(b.a, b.b)],
            K::B => { let (c, h) = ((b.b - b.a) / 4.0, cl((b.b - b.a) / 4.0 - 0.4, 0.5, 1.15)); [b.a + c, b.b - c].map(|m| (m - h, m + h)).to_vec() }
            K::C => { let m = (b.a + b.b) / 2.0; vec![(m - 1.0, m + 1.0)] }
        }).collect();
        let z1 = zb.min(GH - 0.2);
        let mut holes: Vec<[f64; 4]> = vec![];
        if !street { holes = panes.iter().map(|p| [p.0, p.1, 1.1, 3.1]).collect(); for h in holes.clone() { self.window(&w, h) } } else {
            let v = Self::spans(f);
            let at = self.homes(f, &v);
            for (q, (a, b, k)) in v.iter().copied().enumerate() {
                let key = q as i32 + 100 * di as i32;
                if k == K::C { let (a, b) = if di == 0 { (a + 0.3, l + FOOT) } else { (0.0, b - 0.3) }; holes.push([a, b, 0.0, OPEN]); continue }
                let entry = at.contains(&q);
                if self.gr == 3 { holes.push([a, b, 0.0, OPEN]); continue }
                if entry && v.len() < 2 { // a narrow house: the door at one side, the rest is a shop or a window
                    let m = a + ((b - a) * 0.4).min(2.6);
                    holes.push([a, m - 0.25, 0.0, OPEN]); self.entry(&w, a, m - 0.25);
                    if self.gr == 2 { holes.push([m + 0.25, b, 0.0, OPEN]); self.shop(&w, m + 0.25, b, key) } else { let h = [m + 0.4, b - 0.2, 0.95, 3.15]; holes.push(h); self.window(&w, h); self.planter(&w, m + 0.3, b - 0.1) }
                } else if entry { holes.push([a, b, 0.0, OPEN]); self.entry(&w, a, b) } else if self.gr == 2 { holes.push([a, b, 0.0, OPEN]); self.shop(&w, a, b, key) } else {
                    for p in panes.iter().filter(|p| p.0 > a - 0.1 && p.1 < b + 0.1) { let h = [p.0, p.1, 0.95, 3.15]; holes.push(h); self.window(&w, h) }
                    self.planter(&w, a + 0.1, b - 0.1)
                }
            }
        }
        self.pierced(&w, "Stone", u0, u1, FOOT, 0.0, z1, &holes);
        // from afar: dark openings; one sees the paving of the walk through the lower half of its own
        if lv == 2 { for h in &holes { let m = if street && self.gr == 3 { 2.4 } else { h[2] }; self.q(&w, "Pave", h[0], h[1], FOOT + 0.03, h[2], m); self.q(&w, "Dark~", h[0], h[1], FOOT + 0.03, m, h[3]) } }
        // a granite plinth wherever the wall comes down to the pavement
        let mut cur = u0 - 0.06;
        let mut solid = vec![];
        for h in holes.iter().filter(|h| h[2] < 0.1) { solid.push((cur, h[0])); cur = h[1] }
        solid.push((cur, u1 + 0.06));
        if lv < 2 { for (a, b) in solid { if b - a > 0.1 { self.skin(&w, "Plinth", a, b, FOOT, FOOT + 0.06, 0.0, 0.62, if lv == 0 { "ftlr" } else { "f" }) } } }
        if z1 >= zb - 0.01 { return }
        for fl in 1..self.g0 {
            let (a, b) = (if fl == 1 { z1 } else { self.z(fl) - SLAB }, if fl + 1 == self.g0 { zb } else { self.z(fl + 1) - SLAB });
            let holes: Vec<[f64; 4]> = panes.iter().map(|p| [p.0, p.1, self.z(fl) + SILL, self.z(fl) + HEAD]).collect();
            self.pierced(&w, "Stone", u0, u1, FOOT, a, b, &holes);
            for h in holes { self.window(&w, h) }
        }
    }
    /// A window in the stone: its reveal, glass, sill and bars.
    fn window(&mut self, w: &Wall, h: [f64; 4]) {
        let ([a, b, z0, z1], l) = (h, self.m.l);
        if l == 2 { return self.q(w, "Glass~", a, b, FOOT + 0.03, z0, z1) }
        let o = -0.2;
        self.cheeks(w, "Stone", a, b, o, FOOT, z0, z1);
        self.skin(w, "Stone", a, b, o, FOOT, z1, z1, "d");
        let u: Vec<f64> = lights(b - a).iter().map(|k| a + (b - a) * k).collect();
        if self.thin > 1 { self.gl(w, "Glass", a, b, o, z0, z1, 3.0, (a * 7.0) as i32) } else { for p in u.windows(2) { self.gl(w, "Glass", p[0], p[1], o, z0, z1, 1.0, (a * 7.0) as i32) } }
        self.skin(w, "Trim", a - 0.08, b + 0.08, o, FOOT + 0.07, z0 - 0.12, z0, if self.thin < 1 { "ftdlr" } else { "ft" });
        let (h, faces) = if self.thin > 0 { (0.055, "f") } else { (0.035, "flr") };
        for u in u { let u = cl(u, a + h, b - h); self.skin(w, "Frame", u - h, u + h, o, o + 0.07, z0, z1, faces) }
        if l == 1 || self.thin > 1 { return }
        for (p, q) in [(z0, z0 + 0.07), (z1 - 0.07, z1)] { self.skin(w, "Frame", a, b, o, o + 0.07, p, q, "f") }
    }
    /// A clipped box hedge in a stone trough along the wall.
    fn planter(&mut self, w: &Wall, a: f64, b: f64) {
        let (l, o0, o1) = (self.m.l, FOOT + 0.02, FOOT + 0.36);
        if l == 2 { return self.q(w, "Leaf", a, b, o1, 0.0, 0.95) }
        self.skin(w, "Plinth", a, b, o0, o1, 0.0, 0.5, "flrt");
        self.skin(w, "Leaf", a + 0.06, b - 0.06, o0, o1 - 0.05, 0.48, 0.92, "flrt")
    }
    /// upright bars across a pane from a to b, and a bar at height zb
    #[allow(clippy::too_many_arguments)]
    fn bars(&mut self, w: &Wall, mat: &str, a: f64, b: f64, o: f64, z0: f64, z1: f64, zb: f64) {
        let n = ((b - a) / 1.5).round().max(1.0) as i32;
        for q in 0..=n { let u = cl(a + (b - a) * q as f64 / n as f64, a + 0.045, b - 0.045); self.bx(w, mat, u - 0.045, u + 0.045, o, o + 0.12, z0, z1, "kbt") }
        for (p, q) in [(zb - 0.05, zb + 0.05), (z1 - 0.1, z1)] { if p > z0 + 0.3 { self.bx(w, mat, a, b, o, o + 0.11, p, q, "klr") } }
    }
    /// Tells the game of a door (and `board` of a sign): at every level of detail, for it asks the far version.
    fn way(&mut self, w: &Wall, u: f64, o: f64, home: bool) {
        let (p, q) = (w.at(u, o, 0.0), if home { self.ways } else { self.i.doors.len() });
        self.i.doors.insert(q, [p[0], p[1]]);
        self.ways += home as usize
    }
    /// a pair of doors, h wide each, in the shop's own metal
    #[allow(clippy::too_many_arguments)]
    fn doors(&mut self, w: &Wall, c: f64, h: f64, o: f64, z0: f64, zt: f64, pair: bool) {
        for s in if pair { vec![-1.0, 1.0] } else { vec![0.0] } {
            let (a, b) = if s == 0.0 { (c - h, c + h) } else if s < 0.0 { (c - h, c - 0.02) } else { (c + 0.02, c + h) };
            for (p, q) in [(a, a + 0.12), (b - 0.12, b)] { self.bx(w, "Bronze", p, q, o, o + 0.13, z0, zt, "kb") }
            for (p, q) in [(z0, z0 + 0.28), (zt - 0.14, zt)] { self.bx(w, "Bronze", a + 0.12, b - 0.12, o, o + 0.12, p, q, "klr") }
            let e = if s == 0.0 { b - 0.2 } else { c + s * 0.18 };
            self.bx(w, "Glow", e - 0.02, e + 0.02, o + 0.15, o + 0.2, z0 + 0.85, z0 + 1.5, "");
        }
    }
    /// a blank sign, dark, for the game writes a shop's name on it in a pale ink
    fn board(&mut self, w: &Wall, u: f64, z: f64, bw: f64, bh: f64, o: f64) {
        if bw < 1.6 || bh < 0.35 { return }
        if self.m.l == 0 { self.skin(w, "Bronze", u - bw / 2.0 - 0.05, u + bw / 2.0 + 0.05, o - 0.05, o - 0.012, z - bh / 2.0 - 0.05, z + bh / 2.0 + 0.05, "flrtd") }
        if self.m.l < 2 { self.q(w, "Sign", u - bw / 2.0, u + bw / 2.0, o, z - bh / 2.0, z + bh / 2.0) }
        let p = w.at(u, o, z);
        self.i.boards.push(Board { x: p[0], y: p[1], z, face: w.o[1].atan2(w.o[0]), w: bw, h: bh });
    }
    /// The way in to the homes: a stone porch, a bronze pair of doors in glass, lamps, and a canvas canopy on two poles.
    fn entry(&mut self, w: &Wall, a: f64, b: f64) {
        let (l, c, dp, zt) = (self.m.l, (a + b) / 2.0, 1.25, OPEN);
        self.way(w, c, -dp, true);
        self.canopy(w, c, cl((b - a) / 2.0 - 0.35, 0.95, 1.35));
        if l == 2 { return }
        self.cheeks(w, "Stone", a, b, -dp, FOOT, 0.0, zt);
        self.skin(w, "Ceiling", a, b, -dp, FOOT, zt, zt, "d");
        self.gl(w, "Shop", a, b, -dp, PAVE, zt, 2.0, 1);
        let h = cl((b - a) / 2.0 - 0.1, 0.7, 1.0);
        for (p, q) in [(a, c - h), (c + h, b)] { if q - p > 0.3 { self.bars(w, "Bronze", p, q, -dp, PAVE, zt, 2.5) } }
        self.bars(w, "Bronze", c - h, c + h, -dp, 2.5, zt, 0.0);
        self.doors(w, c, h, -dp + 0.02, PAVE, 2.5, true);
        self.flank(w, a, b, h, dp)
    }
    /// What marks the door to the homes in its opening a to b: a lamp on each pier, a clipped ball of box in a tub on each side.
    fn flank(&mut self, w: &Wall, a: f64, b: f64, h: f64, dp: f64) {
        if self.m.l > 0 { return }
        for u in [a - 0.32, b + 0.32] { self.bx(w, "Bronze", u - 0.12, u + 0.12, FOOT, FOOT + 0.2, 2.72, 2.8, ""); self.bx(w, "Glow", u - 0.09, u + 0.09, FOOT + 0.02, FOOT + 0.18, 2.3, 2.72, "k") }
        for s in [-1.0, 1.0] {
            let u = (a + b) / 2.0 + s * (h + 0.55);
            if u - 0.3 < a || u + 0.3 > b { continue }
            let p = w.at(u, 0.35 - dp, PAVE);
            self.m.prism("Plinth", &ngon(p[0], p[1], 0.27, 8, 0.0), PAVE, PAVE + 0.5, None, None);
            self.ball(p[0], p[1], PAVE + 0.82, 0.38);
        }
    }
    fn ball(&mut self, x: f64, y: f64, z: f64, r: f64) {
        let ring = |a: f64| -> Vec<V3> { ngon(x, y, r * a.cos(), 8, 0.0).iter().map(|p| at(*p, z + r * a.sin())).collect() };
        let v: Vec<Vec<V3>> = [-0.9, -0.3, 0.35, 0.95].iter().map(|a| ring(*a)).collect();
        for k in 0..3 { for q in 0..8 { let e = (q + 1) % 8; self.m.quad("Leaf", v[k][q], v[k][e], v[k + 1][e], v[k + 1][q]) } }
        self.m.poly("Leaf", &v[3]);
    }
    /// The canopy over the pavement: a round canvas top on a straight edge with a pale hem.
    fn canopy(&mut self, w: &Wall, c: f64, h: f64) {
        let (l, o0, o1, z0, z1) = (self.m.l, FOOT, 2.1, 2.5, 2.94);
        let n = self.m.pick(6, 4, 2);
        let arc: Vec<(f64, f64)> = (0..=n).map(|q| { let t = std::f64::consts::PI * q as f64 / n as f64; (c - h * t.cos(), z1 + 0.4 * h * t.sin()) }).collect();
        for p in arc.windows(2) { self.m.quad("Canvas", w.at(p[0].0, o1, p[0].1), w.at(p[1].0, o1, p[1].1), w.at(p[1].0, o0, p[1].1), w.at(p[0].0, o0, p[0].1)) }
        let front: Vec<V3> = [w.at(c - h, o1, z0), w.at(c + h, o1, z0)].into_iter().chain(arc.iter().rev().map(|p| w.at(p.0, o1, p.1))).collect();
        self.m.poly("Canvas", &front);
        self.skin(w, "Canvas", c - h, c + h, o0, o1, z0, z1, "lr");
        if l == 2 { return }
        self.skin(w, "Canvas", c - h, c + h, o0, o1, z1 - 0.06, z1, "d");
        self.skin(w, "Trim", c - h - 0.012, c + h + 0.012, o0, o1 + 0.012, z0 - 0.02, z0 + 0.07, "flr");
        for s in [-1.0, 1.0] { // two brass poles
            let u = c + s * (h - 0.07);
            self.bx(w, "Glow", u - 0.035, u + 0.035, o1 - 0.12, o1 - 0.05, PAVE - 0.1, z0 + 0.1, "bt");
            if l == 0 { self.skin(w, "Bronze", u - 0.09, u + 0.09, o1 - 0.18, o1, PAVE - 0.08, 0.14, "flrt") }
        }
    }
    /// One shop: stone sides, a bronze front with a sign over it, large panes on a low sill, its own door, an awning.
    fn shop(&mut self, w: &Wall, a: f64, b: f64, key: i32) {
        let (l, dp, zs) = (self.m.l, 0.3, 2.86);
        let c = (a + b) / 2.0;
        self.board(w, c, (zs + OPEN) / 2.0 + 0.04, (b - a - 0.7).min(4.4), 0.46, 0.08);
        self.awning(w, a + 0.06, b - 0.06, zs + 0.02);
        let mid = b - a > 5.0;
        let d = if mid { c } else if self.r(key, 1, 1) < 0.5 { a + 0.85 } else { b - 0.85 };
        self.way(w, d, -dp, false);
        if l == 2 { return }
        self.cheeks(w, "Stone", a, b, -dp, FOOT, 0.0, OPEN);
        self.skin(w, "Stone", a, b, 0.0, FOOT, OPEN, OPEN, "d");
        self.skin(w, "Bronze", a, b, -dp, 0.0, zs, zs, "d");
        self.q(w, "Bronze", a, b, 0.0, zs, OPEN);
        self.gl(w, "Shop", a, b, -dp, PAVE, zs, ((b - a) / 1.5).round(), key);
        for (p, q) in [(a, d - 0.52), (d + 0.52, b)] { if q - p > 0.25 { self.skin(w, "Plinth", p, q, -dp, 0.0, 0.0, 0.52, "ftlr"); self.bars(w, "Bronze", p, q, -dp, 0.52, zs, 0.0) } }
        self.doors(w, d, 0.52, -dp + 0.02, PAVE, 2.45, false);
        self.bx(w, "Bronze", d - 0.52, d + 0.52, -dp, 0.0, zs - 0.08, zs, "k");
    }
    /// canvas from the wall out over the pavement, with a hanging edge
    fn awning(&mut self, w: &Wall, a: f64, b: f64, z: f64) {
        let (l, o0, o1, drop) = (self.m.l, 0.02, 1.15, 0.56);
        let zl = z - drop;
        self.m.quad("Canvas", w.at(a, o1, zl), w.at(b, o1, zl), w.at(b, o0, z), w.at(a, o0, z));
        self.q(w, "Canvas", a, b, o1, zl - 0.2, zl);
        if l == 2 { return }
        self.m.poly("Canvas", &[w.at(a, o0, zl), w.at(a, o1, zl), w.at(a, o0, z)]);
        self.m.poly("Canvas", &[w.at(b, o1, zl), w.at(b, o0, zl), w.at(b, o0, z)]);
        if l == 0 { self.m.quad("Canvas", w.at(a, o0, z), w.at(b, o0, z), w.at(b, o1, zl), w.at(a, o1, zl)); self.rear(w, "Canvas", a, b, o1, zl - 0.2, zl) }
    }
    /// Street level 3, a covered walk: the piers come down to the pavement, the shops and the door stand back behind them.
    fn walk(&mut self, t: &Tier) {
        let (l, r) = (self.m.l, t.r);
        let dp = cl(wide(r).min(deep(r)) * 0.17, 1.5, 2.6);
        let i = [r[0] + 0.3, r[1] + dp, r[2] - dp, r[3] - 0.3];
        let ((s, sl), (e, el)) = (wall(r, 0), wall(r, 1));
        let (a1, b0) = (sl - dp, dp);
        if l < 2 {
            self.flat_down("Ceiling", [r[0], r[1] - FOOT, r[2] + FOOT, i[1]], OPEN);
            self.flat_down("Ceiling", [i[2], i[1], r[2] + FOOT, r[3]], OPEN);
            // the shut ends of the walk, and the glass
            self.m.quad("Stone", [i[0], r[1], 0.0], [i[0], i[1], 0.0], [i[0], i[1], OPEN], [i[0], r[1], OPEN]);
            self.m.quad("Stone", [i[2], i[3], 0.0], [r[2], i[3], 0.0], [r[2], i[3], OPEN], [i[2], i[3], OPEN]);
            self.gl(&s, "Shop", 0.3, a1, -dp, PAVE, OPEN, (a1 / 1.5).round(), 1);
            self.gl(&e, "Shop", b0, el - 0.3, -dp, PAVE, OPEN, ((el - b0) / 1.5).round(), 2);
            let (x, y) = (r[2] + FOOT, r[1] - FOOT);
            self.m.prism("Stone", &rect(x - 0.8, y, x, y + 0.8), 0.0, OPEN, None, None);
        }
        for (di, w, a, b) in [(0, &s, 0.3, a1), (1, &e, b0, el - 0.3)] {
            let f = self.face(t, di);
            let v = Self::spans(&f);
            let homes = self.homes(&f, &v);
            if l < 2 { self.skin(w, "Plinth", a, b, -dp, 0.08 - dp, 0.0, 0.42, "ft"); self.bars(w, "Bronze", a, b, -dp, PAVE, OPEN, 2.5) }
            let mut cur = f64::NEG_INFINITY;
            for (n, (p, q, k)) in v.into_iter().enumerate() {
                let (p, q) = if k == K::C { if di == 0 { (p + 0.3, q - 0.7) } else { (0.7, q - 0.3) } } else { (p, q) };
                let (c, home) = (cl((p + q) / 2.0, a + 1.0, b - 1.0), homes.contains(&n));
                let shop = !home && q - p > 3.6 && k != K::C;
                if home || shop { self.way(w, c, -dp, home) }
                if shop { self.board(w, c, self.over(), (q - p - 0.6).min(4.0), 0.36, FOOT + 0.04) }
                if l == 2 { continue }
                // the piers' sides and backs, a lamp in the ceiling, the doors; those to the homes under a pale slab
                self.cheeks(w, "Stone", p, q, -0.5, FOOT, 0.0, OPEN);
                if cur.is_finite() { self.rear(w, "Stone", cur, p, -0.5, 0.0, OPEN) }
                cur = q;
                if l == 0 { let y = -dp / 2.0; self.bx(w, "Glow", c - 0.16, c + 0.16, y - 0.16, y + 0.16, OPEN - 0.06, OPEN - 0.01, "t") }
                if home || shop { self.doors(w, c, 0.95, 0.03 - dp, PAVE, 2.5, true) }
                if home { self.skin(w, "Trim", c - 1.3, c + 1.3, -dp, 0.85 - dp, 2.56, 2.74, "flrtd"); self.flank(w, p, q, 1.0, dp) }
            }
        }
    }
}
