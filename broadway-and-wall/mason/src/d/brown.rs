//! BROWNSTONES, after the row houses of Park Slope and Harlem, New York (1880 to 1900), and the walk-ups of the East
//! Village: a stone front with a high stoop, tall windows with carved heads that get lower floor by floor, a deep
//! cornice, and behind it a roof and a garden that are lived in. Shape 1 a flat front, 2 a bow front under a slate
//! mansard and a gable, 3 a walk-up with light courts and a fire escape.
//!
//! A lot is one or more houses across. Each house takes its looks (`Look`) from the size of the lot alone, so it keeps
//! them whatever a player does to its floors, street level or finish, and all three levels of detail agree. Thousands
//! stand in one view: walls are cut only where a window is, and a party wall is one face.
//!
//! Everything is drawn in a house's own measures (`Fr`): u along the street from its left end, o out of its front wall
//! (behind it: negative), z up.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Board, Info, Lot};
use std::f64::consts::PI;

/// the paving; how high a mansard is and how far it leans back; a parapet over its roof
const PAV: f64 = 0.08;
const MH: f64 = 2.75;
const ML: f64 = 0.95;
const PP: f64 = 0.36;
const WALL: [&str; 4] = ["WallA", "WallB", "WallC", "WallD"];
const BASE: [&str; 4] = ["BaseA", "BaseB", "BaseC", "BaseD"];
const TRIM: [&str; 4] = ["TrimA", "TrimB", "TrimC", "TrimD"];
const WINF: [&str; 4] = ["WinFA", "WinFB", "WinFC", "WinFD"];
const SIDE: [&str; 3] = ["SideA", "SideB", "SideC"];
const FLUE: [&str; 3] = ["FlueA", "FlueB", "FlueC"];
const COR: [&str; 3] = ["CorA", "CorB", "CorC"];
const DOOR: [&str; 5] = ["DoorA", "DoorB", "DoorC", "DoorD", "DoorE"];
const SASH: [&str; 3] = ["SashA", "SashB", "SashC"];
const AWN: [&str; 4] = ["AwnA", "AwnB", "AwnC", "AwnD"];

/// striped cloth from further off
const AWNM: [&str; 4] = ["AwnMA", "AwnMB", "AwnMC", "AwnMD"];

/// Chance for one piece, by its own number: a piece that one level of detail leaves out never moves another.
struct Dice(u64);
impl Dice {
    fn f(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let v = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((v ^ (v >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    /// a dice of its own for one thing, so that what a level leaves out of it moves nothing after it
    fn own(&mut self) -> Dice { Dice((self.f() * 9e15) as u64) }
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
    /// what looks right (east of a south front) at u, left, and back; each starts at its own left end
    fn right(&self, u: f64, o: f64) -> Fr { Fr::new(self.p(u, o), [-self.o[0], -self.o[1]]) }
    fn left(&self, u: f64, o: f64) -> Fr { Fr::new(self.p(u, o), self.o) }
    fn back(&self, u: f64, o: f64) -> Fr { Fr::new(self.p(u, o), [-self.d[0], -self.d[1]]) }
}
fn between(p: V2, q: V2) -> (Fr, f64) { let l = (q[0] - p[0]).hypot(q[1] - p[1]).max(1e-6); (Fr::new(p, [(q[0] - p[0]) / l, (q[1] - p[1]) / l]), l) }
fn turn(p: &[V2]) -> f64 { (0..p.len()).map(|i| { let (a, b) = (p[i], p[(i + 1) % p.len()]); a[0] * b[1] - a[1] * b[0] }).sum() }
fn rnd(x: f64) -> usize { x.round().max(0.0) as usize }

/// A hole in a wall: its middle, its sill, its size. arch: 0 flat, 1 a low arch, 2 a round one. head: 0 none, 1 a flat
/// lintel with a cap, 2 a pediment, 3 a curved hood, 4 a lintel with ears, 5 a keystone arch.
#[derive(Clone, Copy)]
struct Op { u: f64, z: f64, w: f64, h: f64, arch: u8, head: u8, kind: K }
#[derive(Clone, Copy, PartialEq)]
enum K { Win, Low, Door, French, Rear }
/// What a neighbour's hand made of a house: nothing here knows of floors, street level or finish.
#[derive(Clone, Copy)]
struct Look { seed: u64, tone: usize, side: usize, head: u8, cor: usize, cort: usize, up: f64, door: usize, sash: usize, roof: usize, flip: bool, gar: f64, wing: f64, round: bool, crown: usize, stone: bool, awn: usize }
impl Look { fn die(&self, k: u64) -> Dice { let mut d = Dice(self.seed ^ k.wrapping_mul(0x0000_0100_0000_01b3).rotate_left(17)); d.f(); d } }
/// What stands beside a house: another lot's wall, the next house of this lot (its depth and its top), or a street.
#[derive(Clone, Copy)]
enum Side { Party, House(f64, f64), Open }
/// One house: its front's frame, its width, how far its front stands back from the street, and how far its lot reaches
/// behind the front; its floors' levels, the last one the eaves.
#[derive(Clone)]
struct H { f: Fr, w: f64, s: f64, back: f64, dep: f64, n: usize, lv: Vec<f64>, zf: f64, zr: f64, zt: f64, nb: usize, sh: u8, gr: u8, l: Look, west: Side, east: Side,
    /// a step of a player's own building with another on it: no light courts
    under: bool }
impl H {
    fn ze(&self) -> f64 { self.lv[self.n] }
    /// l on an open side, else nothing
    fn open(&self, l: f64) -> f64 { if let Side::Open = self.east { l } else { 0.0 } }
    /// the only house of its lot
    fn alone(&self) -> bool { matches!((self.west, self.east), (Side::Party, Side::Party)) }
    fn wall(&self) -> &'static str { WALL[self.l.tone] }
    fn trim(&self) -> &'static str { TRIM[self.l.tone] }
    fn side(&self) -> &'static str { SIDE[self.l.side] }
    fn bw(&self) -> f64 { self.w / self.nb as f64 }
    /// the middle of window bay i, and the bay with the door
    fn bay(&self, i: usize) -> f64 { (i as f64 + 0.5) * self.bw() }
    fn db(&self) -> usize { if self.l.flip { self.nb - 1 } else { 0 } }
    /// where the front wall begins: over the shop, or on the ground
    fn foot(&self) -> f64 { if self.gr == 2 { self.lv[1] - 0.2 } else { 0.0 } }
    /// how high floor k is inside
    fn tall(&self, k: usize) -> f64 { if self.sh == 2 && k + 1 == self.n { MH } else { self.lv[k + 1] - self.lv[k] } }
    fn head(&self, k: usize) -> u8 { match k { _ if self.sh == 1 && self.l.crown == 4 => 1, 0 => self.l.head, _ if k + 1 == self.n => 1, _ => [1, 1, 3, 4, 1][self.l.head as usize % 5] } }
    /// the window of floor k: its width, height and sill over the floor
    fn size(&self, k: usize) -> V3 {
        let w = (self.bw() * 0.47).clamp(0.85, 1.25);
        match k { 0 => [w * 1.05, 2.75, 0.4], 1 => [w, 2.3, 0.55], 2 => [w * 0.97, 2.1, 0.55], 3 => [w * 0.94, 1.9, 0.55], _ => [w * 0.94, 1.8, 0.55] }
    }
}
struct B<'a> { m: &'a mut Mesh, info: Info }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    for s in ["Green", "Green2", "Leaf", "Leaf2", "Bloom"] { m.soft.push(s.into()) }
    let mut r = Rand::new((lot.w * 1000.0).round() as i64 * 100_003 + (lot.d * 1000.0).round() as i64 * 17);
    let base: Vec<f64> = (0..8).map(|_| r.random()).collect();
    let looks: Vec<Look> = (0..8).map(|i| {
        let q: Vec<f64> = (0..16).map(|_| r.random()).collect();
        let n = |k: usize, m: usize| ((q[k] * m as f64) as usize).min(m - 1);
        // (houses of one lot never share a tone, a cornice, a door or a roof with the next)
        let go = |b: f64, m: usize, step: usize| ((b * m as f64) as usize + i * step) % m;
        Look {
            seed: (q[0] * 1e15) as u64, tone: go(base[0], 4, if base[5] < 0.5 { 1 } else { 3 }), side: n(1, 3), head: 1 + ((base[1] * 4.0) as usize + i) as u8 % 4, cor: go(base[2], 5, 2),
            cort: if q[2] < 0.5 { 0 } else if q[2] < 0.8 { 1 } else { 2 }, up: q[3] * 0.8, door: go(base[3], 5, 2), sash: if q[4] < 0.45 { 0 } else { 1 + n(5, 2) }, roof: go(base[4], 5, if base[6] < 0.5 { 2 } else { 3 }),
            flip: if i == 0 { base[7] < 0.4 } else { q[6] < 0.4 }, gar: q[7], wing: q[8], round: q[9] < 0.5, crown: go(base[6], 5, 2), stone: q[10] < 0.5, awn: n(11, 4),
        }
    }).collect();
    let mut b = B { m, info: Info { pave: PAV, ..Info::default() } };
    let (x, y) = (lot.w / 2.0, lot.d / 2.0);
    // as many houses as fit at 6 to 9 m; more than one: the last has windows on its open side, behind a narrow green strip
    let nh = if lot.w < 10.6 { 1 } else { rnd(lot.w / 7.8).max(2) };
    let strip = if nh > 1 && lot.w / nh as f64 > 6.6 { 0.75 } else { 0.0 };
    let hw = (lot.w - strip) / nh as f64;
    let (sh, gr, n) = (lot.shape.clamp(1, 3), lot.ground.clamp(1, 3), lot.floors.max(1) as usize);
    let s = if lot.d >= 17.0 { 3.05 } else { cl(lot.d * 0.18, 0.85, 3.05) };
    // (a step of a player's own building fills its lot, up to the stoop)
    let s = if lot.raised { 0.35 } else if lot.under { s.min(1.35) } else if sh == 3 { match gr { 1 => s.min(1.35), 2 => s.min(0.35), _ => s } } else { s };
    let back = lot.d - s;
    let hs: Vec<H> = (0..nh).map(|i| {
        let l = looks[i % 8];
        // the floors: the parlour is tall, each floor over it a little lower
        let steps = if gr != 1 { 1.0 } else if sh == 3 { 3.0 } else if s >= 2.9 { 10.0 } else if sh == 1 { 8.0 } else { ((s - 0.5) / 0.26).floor().max(2.0) };
        let mut lv = vec![if gr == 1 { steps * 0.17 } else { 0.17 }];
        for k in 0..n {
            let h = if k == 0 { if gr == 2 { 4.15 } else if sh == 3 { 3.6 } else { 3.95 } } else if sh == 3 { 3.05 } else { [3.45, 3.15, 2.95, 2.85][(k - 1).min(3)] };
            lv.push(lv[k] + h)
        }
        if sh == 2 { lv[n] = lv[n - 1] } // (its top floor is the mansard)
        let yard = if lot.step() { 0.0 } else if sh == 3 { if back > 11.0 { cl(back * 0.12, 1.6, 3.4) + base[5] * 1.2 } else { 0.0 } } else if back > 7.6 { cl(back * 0.33, 1.7, 14.0) * (0.85 + 0.3 * l.gar) } else { 0.0 };
        let dep = (back - yard).max(3.2).min(back);
        let ze = lv[n];
        let (zf, up) = (if sh == 2 { ze - 0.12 } else { ze - 0.12 + l.up * 0.55 }, l.up);
        let zr = if sh == 2 { ze + MH } else { zf + 0.4 };
        let zt = if sh == 2 { ze + MH + 0.1 } else { zf + 0.95 + up * 0.45 };
        let nb = if sh == 3 { if hw < 5.2 { 2 } else if hw < 6.4 { 3 } else if hw < 9.7 { 4 } else { 5 } } else if hw < 5.3 { 2 } else if hw < 9.3 { 3 } else { 4 };
        H { f: Fr::new([-x + hw * i as f64, -y + s], [1.0, 0.0]), w: hw, s, back, dep, n, lv, zf, zr, zt, nb, sh, gr, l, west: Side::Party, east: if nh > 1 && i == nh - 1 && strip > 0.0 { Side::Open } else { Side::Party }, under: lot.under }
    }).collect();
    let mut hs = hs;
    for i in 1..nh { let (a, c) = ((hs[i - 1].dep, hs[i - 1].zr + PP), (hs[i].dep, hs[i].zr + PP)); hs[i].west = Side::House(a.0, a.1); hs[i - 1].east = Side::House(c.0, c.1) }
    b.m.quad("Pave", [-x, -y, PAV], [x, -y, PAV], [x, y, PAV], [-x, y, PAV]);
    b.info.foot = crate::Foot { floors: 1, z: hs[0].lv[1], each: 3.05 };
    for h in &hs { b.house(h) }
    b.info.eaves = hs.iter().map(|h| h.zr).fold(0.0, f64::max);
    b.info
}

impl B<'_> {
    // ================================================================ pieces
    /// a flat face on the wall
    #[allow(clippy::too_many_arguments)]
    fn q(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        if u1 - u0 < 1e-3 || z1 - z0 < 1e-3 { return }
        self.m.quad(mat, f.at(u0, o, z0), f.at(u1, o, z0), f.at(u1, o, z1), f.at(u0, o, z1))
    }
    /// glass, its corners' measures kept off the bars the city's glass draws
    #[allow(clippy::too_many_arguments)]
    fn gl(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        let p = [f.at(u0, o, z0), f.at(u1, o, z0), f.at(u1, o, z1), f.at(u0, o, z1)];
        self.pane(mat, p)
    }
    fn pane(&mut self, mat: &str, p: [V3; 4]) { self.m.quad_uv(mat, p[0], p[1], p[2], p[3], [[0.14, 0.5], [1.38, 0.5], [1.38, 3.2], [0.14, 3.2]], [9.0, 12.0]) }
    #[allow(clippy::too_many_arguments)]
    fn lid(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z: f64) {
        self.m.quad(mat, f.at(u0, o1, z), f.at(u1, o1, z), f.at(u1, o0, z), f.at(u0, o0, z))
    }
    /// The named faces of a box, whatever its size: front, back, left, right, top, under.
    #[allow(clippy::too_many_arguments)]
    fn skin(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, faces: &str) {
        for c in faces.chars() {
            match c {
                'f' => self.m.quad(mat, f.at(u0, o1, z0), f.at(u1, o1, z0), f.at(u1, o1, z1), f.at(u0, o1, z1)),
                'k' => self.m.quad(mat, f.at(u1, o0, z0), f.at(u0, o0, z0), f.at(u0, o0, z1), f.at(u1, o0, z1)),
                'l' => self.m.quad(mat, f.at(u0, o0, z0), f.at(u0, o1, z0), f.at(u0, o1, z1), f.at(u0, o0, z1)),
                'r' => self.m.quad(mat, f.at(u1, o1, z0), f.at(u1, o0, z0), f.at(u1, o0, z1), f.at(u1, o1, z1)),
                'u' => self.m.quad(mat, f.at(u0, o0, z0), f.at(u1, o0, z0), f.at(u1, o1, z0), f.at(u0, o1, z0)),
                _ => self.lid(f, mat, u0, u1, o0, o1, z1),
            }
        }
    }
    /// An outline [u, z] pulled out from o0 to o1: its face in `mat`, its edge in `rim`. `back`: its back too.
    #[allow(clippy::too_many_arguments)]
    fn exo(&mut self, f: &Fr, mat: &str, rim: &str, pts: &[V2], o0: f64, o1: f64, back: bool) {
        let mut p = pts.to_vec();
        if turn(&p) < 0.0 { p.reverse() }
        let n = p.len();
        let r: Vec<V3> = p.iter().map(|q| f.at(q[0], o1, q[1])).collect();
        self.m.poly(mat, &r);
        if back { let r: Vec<V3> = p.iter().rev().map(|q| f.at(q[0], o0, q[1])).collect(); self.m.poly(mat, &r) }
        if rim.is_empty() { return }
        for i in 0..n { let (a, b) = (p[i], p[(i + 1) % n]); self.m.quad(rim, f.at(a[0], o0, a[1]), f.at(b[0], o0, b[1]), f.at(b[0], o1, b[1]), f.at(a[0], o1, a[1])) }
    }
    /// an outline [o, z] pulled along the wall from u0 to u1
    fn exu(&mut self, f: &Fr, mat: &str, pts: &[V2], u0: f64, u1: f64) {
        let p: Vec<V2> = pts.iter().map(|q| [-q[0], q[1]]).collect();
        self.exo(&f.right(u1, 0.0), mat, mat, &p, u0 - u1, 0.0, true)
    }
    /// A moulding: a section [out, z] (from the wall at its foot, round the outside, to its top) run along a line in the
    /// plan, mitred at the corners.
    fn run(&mut self, mat: &str, path: &[V2], sect: &[V2], caps: bool) {
        let e: Vec<Fr> = path.windows(2).map(|w| between(w[0], w[1]).0).collect();
        let k = path.len();
        let out: Vec<V2> = (0..k).map(|i| {
            let (a, b) = (e[i.max(1) - 1].o, e[i.min(k - 2)].o);
            let t = 1.0 + a[0] * b[0] + a[1] * b[1];
            [(a[0] + b[0]) / t, (a[1] + b[1]) / t]
        }).collect();
        let p = |i: usize, q: V2| [path[i][0] + out[i][0] * q[0], path[i][1] + out[i][1] * q[0], q[1]];
        for i in 0..k - 1 { for w in sect.windows(2) { self.m.quad(mat, p(i, w[0]), p(i + 1, w[0]), p(i + 1, w[1]), p(i, w[1])) } }
        if caps {
            let a: Vec<V3> = sect.iter().map(|q| p(0, *q)).collect();
            let b: Vec<V3> = sect.iter().rev().map(|q| p(k - 1, *q)).collect();
            self.m.poly(mat, &a); self.m.poly(mat, &b)
        }
    }
    /// a plain band: its face, its top and its underside
    fn band(&mut self, mat: &str, path: &[V2], out: f64, z0: f64, z1: f64) {
        let near: &[V2] = &[[0.0, z0], [out * 0.6, z0], [out, z0 + (z1 - z0) * 0.55], [out, z1], [0.0, z1 + 0.03]];
        let far: &[V2] = &[[0.0, z0 + 0.02], [out, z0], [out, z1], [0.0, z1 + 0.03]];
        self.run(mat, path, if self.m.near() { near } else { far }, true)
    }
    /// rings [radius, height] turned about a point
    fn lathe(&mut self, mat: &str, c: V2, l: &[V2], n: usize, k: f64) {
        for w in l.windows(2) {
            let (a, b) = (ngon(c[0], c[1], w[0][0].max(1e-4), n, k), ngon(c[0], c[1], w[1][0].max(1e-4), n, k));
            for i in 0..n {
                let j = (i + 1) % n;
                if w[1][0] < 0.005 { self.m.poly(mat, &[at(a[i], w[0][1]), at(a[j], w[0][1]), [c[0], c[1], w[1][1]]]) }
                else { self.m.quad(mat, at(a[i], w[0][1]), at(a[j], w[0][1]), at(b[j], w[1][1]), at(b[i], w[1][1])) }
            }
        }
    }
    /// a roof over an outline, up to a point
    fn hat(&mut self, mat: &str, ring: &[V2], z: f64, top: V3) { for i in 0..ring.len() { self.m.poly(mat, &[at(ring[i], z), at(ring[(i + 1) % ring.len()], z), top]) } }
    /// a beam between two points
    fn beam(&mut self, mat: &str, p: V3, q: V3, w: f64, h: f64) {
        let l = sub(q, p);
        let len = dot(l, l).sqrt();
        if len < 1e-3 { return }
        let x = mul(l, 1.0 / len);
        let y = norm(cross([0.0, 0.0, 1.0], x));
        self.m.obox(mat, lerp(p, q, 0.5), x, y, cross(x, y), len, w, h, "")
    }
    // ---------------------------------------------------------------- planting
    fn blob(&mut self, mat: &str, c: V3, r: f64, h: f64, k: f64) {
        let n = self.m.pick(6, 5, 4);
        let l: &[V2] = self.m.pick(&[[0.6, 0.0], [1.0, 0.4], [0.72, 0.8], [0.0, 1.0]], &[[0.75, 0.0], [1.0, 0.45], [0.0, 1.0]], &[[0.85, 0.0], [0.9, 0.5], [0.0, 1.0]]);
        let l: Vec<V2> = l.iter().map(|q| [q[0] * r, c[2] + q[1] * h]).collect();
        self.lathe(mat, [c[0], c[1]], &l, n, k)
    }
    fn tree(&mut self, c: V2, h: f64, r: f64, t: &mut Dice) {
        let t = &mut t.own();
        let (mat, k) = (t.of(&["Leaf", "Green", "Leaf2"]), t.f());
        if self.m.mid() { self.lathe("Trunk", c, &[[0.14, PAV], [0.09, h * 0.5]], 4, k) }
        if self.m.l == 2 { return self.blob(mat, at(c, h * 0.32), r, h * 0.68, k) }
        self.blob(mat, at(c, h * 0.42), r * 0.86, h * 0.58, k);
        for i in 0..self.m.pick(3, 2, 0) {
            let a = PI * 2.0 * (i as f64 / self.m.pick(3.0, 2.0, 1.0) + k);
            self.blob(mat, [c[0] + a.cos() * r * 0.5, c[1] + a.sin() * r * 0.5, h * (0.31 + 0.1 * (i % 2) as f64)], r * 0.62, h * 0.42, k + i as f64 * 0.3)
        }
    }
    /// a strip of low planting: clumps near, one soft bank from further off
    #[allow(clippy::too_many_arguments)]
    fn bed(&mut self, f: &Fr, u0: f64, u1: f64, o0: f64, o1: f64, z: f64, h: f64, t: &mut Dice) {
        let t = &mut t.own();
        if u1 - u0 < 0.25 || o1 - o0 < 0.2 { return }
        let long = u1 - u0 > o1 - o0;
        let (l, w) = if long { (u1 - u0, o1 - o0) } else { (o1 - o0, u1 - u0) };
        if !self.m.near() { return self.skin(f, "BedF", u0 + 0.05, u1 - 0.05, o0 + 0.05, o1 - 0.05, z, z + h * 0.75, "fklrt") }
        self.lid(f, "Soil", u0, u1, o0, o1, z + 0.02);
        let r = (w * 0.56).min(0.5);
        let n = rnd(l / (r * 1.75)).clamp(1, 9);
        for i in 0..n {
            let k = (i as f64 + 0.5) / n as f64;
            let c = if long { f.at(u0 + l * k, (o0 + o1) / 2.0, z) } else { f.at((u0 + u1) / 2.0, o0 + l * k, z) };
            let mat = t.of(&["Green", "Leaf", "Bloom", "Green2", "Leaf2"]);
            self.blob(mat, c, r * t.u(0.9, 1.15), h * t.u(0.65, 1.2), t.f())
        }
    }
    /// A box of planting: a trough with a bank of leaves
    #[allow(clippy::too_many_arguments)]
    fn trough(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z: f64, h: f64, t: &mut Dice) {
        if self.m.l == 2 { return self.skin(f, "BedF", u0, u1, o0, o1, z, z + h + 0.25, "fklrt") }
        self.skin(f, mat, u0, u1, o0, o1, z, z + h, if self.m.near() { "fklrt" } else { "fklr" });
        self.bed(f, u0 + 0.03, u1 - 0.03, o0 + 0.03, o1 - 0.03, z + h, 0.5, t)
    }
    /// An iron railing from p to q (their z the foot of it): rails and bars near, further off a veil in the colour of both
    fn rail(&mut self, p: V3, q: V3, h: f64, gap: f64) {
        let (f, l) = between([p[0], p[1]], [q[0], q[1]]);
        if l < 0.12 { return }
        let up = |u: f64, z: f64| { let k = u / l; f.at(u, 0.0, p[2] + (q[2] - p[2]) * k + z) };
        let mut strip = |u0: f64, u1: f64, z0: f64, z1: f64, mat: &str| {
            let c = [up(u0, z0), up(u1, z0), up(u1, z1), up(u0, z1)];
            self.m.quad(mat, c[0], c[1], c[2], c[3]); self.m.quad(mat, c[1], c[0], c[3], c[2])
        };
        if gap <= 0.0 { return strip(0.0, l, 0.0, h, if p[2] > 3.0 { "VeilR" } else { "Veil" }) }
        strip(0.0, l, h - 0.06, h, "Iron");
        strip(0.0, l, 0.08, 0.13, "Iron");
        let n = rnd(l / gap).max(1);
        for i in 0..=n { let u = 0.02 + (l - 0.04) * i as f64 / n as f64; strip(u - 0.02, u + 0.02, 0.0, h - 0.06, "Iron") }
    }
    fn rails(&mut self, f: &Fr, pts: &[V2], z: f64, h: f64, gap: f64) {
        let gap = if self.m.near() { gap } else { 0.0 };
        for w in pts.windows(2) { self.rail(f.at(w[0][0], w[0][1], z), f.at(w[1][0], w[1][1], z), h, gap) }
    }

    // ================================================================ walls and windows
    /// A wall from u0 to u1 with holes in it, whole strips between the rows of windows.
    #[allow(clippy::too_many_arguments)]
    fn wall(&mut self, h: &H, f: &Fr, mat: &str, u0: f64, u1: f64, z0: f64, z1: f64, ops: &[Op]) {
        // the ground floor of a street front is of a stone of its own
        let (mut mat, line) = (mat, h.lv[1]);
        if mat == h.wall() {
            if z1 <= line + 0.05 { mat = BASE[h.l.tone] } else if z0 < line - 0.3 {
                let (low, high): (Vec<Op>, Vec<Op>) = ops.iter().partition(|o| o.z < line);
                self.wall(h, f, mat, u0, u1, z0, line, &low);
                return self.wall(h, f, mat, u0, u1, line, z1, &high);
            }
        }
        if self.m.l == 2 {
            self.q(f, mat, u0, u1, 0.0, z0, z1);
            for o in ops {
                // (one pane in the mean colour of glass, sash and carving, clear of the wall's own corners)
                let plain = matches!(o.kind, K::Rear | K::Low);
                let e = if plain { 0.0 } else { 0.12 };
                let half = (o.w / 2.0 + e).min(o.u - u0 - 0.17).min(u1 - o.u - 0.17);
                let (c, z0, z1) = match o.kind { K::Door => (DOOR[h.l.door], o.z, o.z + o.h - 0.5), _ if plain => ("WinR", o.z, o.z + o.h), _ => (WINF[h.l.tone], o.z - e, o.z + o.h + e * 1.6) };
                self.q(f, c, o.u - half, o.u + half, 0.04, z0, z1)
            }
            return;
        }
        let mut ops: Vec<Op> = ops.to_vec();
        ops.sort_by(|a, b| a.z.partial_cmp(&b.z).unwrap());
        let mut rows: Vec<(f64, f64, Vec<Op>)> = vec![];
        for o in ops {
            match rows.last_mut() {
                Some(r) if o.z < r.1 - 0.01 => { r.1 = r.1.max(o.z + o.h); r.2.push(o) }
                _ => rows.push((o.z, o.z + o.h, vec![o])),
            }
        }
        let mut z = z0;
        for (lo, hi, mut r) in rows {
            r.sort_by(|a, b| a.u.partial_cmp(&b.u).unwrap());
            self.q(f, mat, u0, u1, 0.0, z, lo);
            let mut u = u0;
            for o in &r {
                let (a, b) = (o.u - o.w / 2.0, o.u + o.w / 2.0);
                self.q(f, mat, u, a, 0.0, lo, hi);
                self.q(f, mat, a, b, 0.0, lo, o.z);
                self.q(f, mat, a, b, 0.0, o.z + o.h, hi);
                u = b;
                self.opening(h, f, mat, o)
            }
            self.q(f, mat, u, u1, 0.0, lo, hi);
            z = hi
        }
        self.q(f, mat, u0, u1, 0.0, z, z1)
    }
    /// What fills a hole: its sides, the glass and its sashes or the door, its sill and its carved head.
    fn opening(&mut self, h: &H, f: &Fr, wall: &str, o: &Op) {
        let (a, b, z0, z1) = (o.u - o.w / 2.0, o.u + o.w / 2.0, o.z, o.z + o.h);
        let (trim, sash) = (if o.kind == K::Rear { "Lintel" } else { h.trim() }, SASH[h.l.sash]);
        let mut t = h.l.die(((o.u * 37.0) as i64 * 131 + (o.z * 11.0) as i64) as u64 ^ (f.o[0] * 3.0 + f.o[1] * 5.0 + 9.0) as u64);
        let door = DOOR[h.l.door];
        let deep = o.kind == K::Door;
        let near = self.m.near();
        let r = if deep { 0.42 } else { 0.2 };
        // its sides
        let rise = match o.arch { 1 => o.w * 0.16, 2 => o.w * 0.5, _ => 0.0 };
        let zs = z1 - rise;
        let side = if deep { trim } else { wall };
        self.m.quad(side, f.at(a, 0.0, z0), f.at(a, -r, z0), f.at(a, -r, zs), f.at(a, 0.0, zs));
        self.m.quad(side, f.at(b, -r, z0), f.at(b, 0.0, z0), f.at(b, 0.0, zs), f.at(b, -r, zs));
        self.lid(f, trim, a, b, -r, 0.0, z0);
        if rise > 0.0 {
            // the corners over an arch
            let k = if near { 6 } else { 4 };
            let arc: Vec<V2> = (0..=k).map(|i| { let g = PI * i as f64 / k as f64; [o.u - o.w / 2.0 * g.cos(), zs + rise * g.sin()] }).collect();
            let half = k / 2;
            let mut l: Vec<V3> = arc[..=half].iter().map(|p| f.at(p[0], 0.0, p[1])).collect();
            l.push(f.at(a, 0.0, z1));
            self.m.poly(wall, &l);
            let mut l: Vec<V3> = arc[half..].iter().map(|p| f.at(p[0], 0.0, p[1])).collect();
            l.push(f.at(b, 0.0, z1));
            self.m.poly(wall, &l);
            if near { for w in arc.windows(2) { self.m.quad(side, f.at(w[0][0], -r, w[0][1]), f.at(w[1][0], -r, w[1][1]), f.at(w[1][0], 0.0, w[1][1]), f.at(w[0][0], 0.0, w[0][1])) } }
        } else if near { self.m.quad(side, f.at(a, -r, z1), f.at(b, -r, z1), f.at(b, 0.0, z1), f.at(a, 0.0, z1)) }
        if deep {
            let zd = z0 + (o.h * 0.76).min(2.45);
            self.gl(f, "Glass", a, b, -r, zd, z1);
            self.q(f, door, a, b, -r, z0, zd);
            if near {
                self.skin(f, door, a, b, -r, -r + 0.09, zd - 0.03, zd + 0.07, "ftu");
                self.q(f, "Iron", o.u - 0.015, o.u + 0.015, -r + 0.012, z0, zd);
                for k in [-1.0, 1.0] {
                    let c = o.u + k * o.w * 0.25;
                    self.gl(f, "Glass", c - o.w * 0.15, c + o.w * 0.15, -r + 0.02, z0 + 1.0, zd - 0.2);
                    self.m.fine = true;
                    self.skin(f, door, c - o.w * 0.17, c + o.w * 0.17, -r, -r + 0.04, z0 + 0.18, z0 + 0.8, "flrt");
                    self.m.fine = false
                }
                self.skin(f, "Brass", o.u + 0.05, o.u + 0.11, -r, -r + 0.07, z0 + 0.98, z0 + 1.08, "flrt")
            }
        } else {
            self.gl(f, "Glass", a, b, -r, z0, z1);
            let blind = if o.kind != K::French && t.f() < 0.45 { o.h * t.u(0.18, 0.5) } else { 0.0 };
            if blind > 0.0 { self.q(f, "Blind", a, b, -r + 0.02, z1 - blind.max(rise + 0.1), z1) }
            let zm = z0 + o.h * if o.kind == K::French { 0.72 } else { 0.5 };
            if near {
                for (x, y, p, q) in [(a, a + 0.07, z0, z1), (b - 0.07, b, z0, z1), (a, b, z0, z0 + 0.09), (a, b, z1 - 0.07 - rise * 0.5, z1), (a, b, zm - 0.035, zm + 0.035)] { self.q(f, sash, x, y, -r + 0.045, p, q) }
                if o.kind == K::French || h.l.head == 4 { self.q(f, sash, o.u - 0.02, o.u + 0.02, -r + 0.04, z0, z1) }
                if o.kind == K::Low { for i in 0..4 { let u = a + o.w * (i as f64 + 0.5) / 4.0; self.q(f, "Iron", u - 0.015, u + 0.015, -0.05, z0, z1) } }
            } else { self.q(f, sash, a, b, -r + 0.05, zm - 0.08, zm + 0.08) }
        }
        // its sill and its head
        if !deep && o.kind != K::French { if near { self.skin(f, trim, a - 0.1, b + 0.1, 0.0, 0.13, z0 - 0.14, z0, "flrtu") } else { self.skin(f, trim, a - 0.1, b + 0.1, 0.0, 0.13, z0 - 0.14, z0, "ft") } }
        if o.kind == K::Low { return }
        if o.kind == K::Rear { return self.skin(f, trim, a - 0.1, b + 0.1, 0.0, 0.03, z1, z1 + 0.2, if near { "ft" } else { "f" }) }
        let (g, p) = if deep { (0.3, 0.42) } else { (0.14, 0.2) }; // how far it reaches over the sides, and out
        if !near {
            if o.head == 0 { return }
            let top = z1 + match o.head { 2 | 3 => 0.42, 5 => 0.26, _ => 0.34 };
            if deep { for (x, y, k) in [(a - g, a, "fl"), (b, b + g, "fr")] { self.skin(f, trim, x, y, 0.0, 0.1, z0, z1, k) } }
            return self.skin(f, trim, a - g, b + g, 0.0, p, z1 + 0.02, top, if deep { "flrt" } else { "ft" });
        }
        if deep {
            for (x, y) in [(a - g, a - 0.02), (b + 0.02, b + g)] {
                self.skin(f, trim, x, y, 0.0, 0.16, z0, z1 + 0.05, "flr");
                self.skin(f, trim, x - 0.03, y + 0.03, 0.0, 0.21, z0, z0 + 0.35, "flrt");
                self.exu(f, trim, &[[0.0, z1 - 0.4], [0.18, z1 - 0.32], [p - 0.05, z1 + 0.05], [0.0, z1 + 0.05]], x + 0.04, y - 0.04)
            }
        }
        match o.head {
            0 => {}
            2 | 3 => {
                self.skin(f, trim, a - g, b + g, 0.0, p * 0.5, z1 + 0.02, z1 + 0.2, "flru");
                let (l, r2, zb, rs) = (a - g - 0.06, b + g + 0.06, z1 + 0.2, o.w * if o.head == 2 { 0.3 } else { 0.24 });
                let mut pts = vec![[l, zb], [r2, zb], [r2, zb + 0.08]];
                if o.head == 2 { pts.push([o.u, zb + 0.08 + rs]) } else { for i in 1..5 { let g = PI * i as f64 / 5.0; pts.push([o.u + (r2 - o.u) * g.cos(), zb + 0.08 + rs * g.sin()]) } }
                pts.push([l, zb + 0.08]);
                self.exo(f, trim, trim, &pts, 0.0, p + 0.04, false);
            }
            5 => {
                // a ring of stones and a keystone
                let (ro, ri) = (o.w * 0.5 + 0.24, o.w * 0.5);
                let k = 6;
                let pt = |r: f64, i: usize| { let g = PI * i as f64 / k as f64; [o.u - r * g.cos(), zs + r * g.sin() * rise / ri] };
                for i in 0..k {
                    let q = [pt(ro, i), pt(ri, i), pt(ri, i + 1), pt(ro, i + 1)];
                    self.m.quad(trim, f.at(q[0][0], 0.09, q[0][1]), f.at(q[1][0], 0.09, q[1][1]), f.at(q[2][0], 0.09, q[2][1]), f.at(q[3][0], 0.09, q[3][1]));
                    self.m.quad(trim, f.at(q[3][0], 0.0, q[3][1]), f.at(q[0][0], 0.0, q[0][1]), f.at(q[0][0], 0.09, q[0][1]), f.at(q[3][0], 0.09, q[3][1]));
                }
                self.skin(f, trim, o.u - 0.1, o.u + 0.1, 0.0, 0.17, z1 - 0.02, z1 + 0.34, "flrt")
            }
            k => {
                self.skin(f, trim, a - g, b + g, 0.0, 0.09, z1, z1 + 0.24, "flr");
                self.skin(f, trim, a - g - 0.05, b + g + 0.05, 0.0, p + 0.02, z1 + 0.24, z1 + 0.34, "flrtu");
                if k == 4 { for (x, y) in [(a - g, a), (b, b + g)] { self.skin(f, trim, x, y, 0.0, 0.09, z1 - 0.34, z1, "flru") } }
            }
        }
    }
    /// A plain brick wall towards the next house: only what stands free of it.
    fn party(&mut self, h: &H, right: bool, o0: f64, o1: f64, z0: f64, z1: f64) {
        let who = if right { h.east } else { h.west };
        let mat = h.side();
        let mut face = |a: f64, b: f64, lo: f64, hi: f64| {
            if a - b > -0.02 || hi - lo < 0.02 { return }
            let f = if right { h.f.right(h.w, b) } else { h.f.left(0.0, a) };
            self.q(&f, mat, 0.0, b - a, 0.0, lo, hi)
        };
        match who {
            Side::Party | Side::Open => {
                face(o0, o1, z0, z1);
                if o1 - o0 > 5.0 && self.m.mid() {
                    // the flues show in it as broad strips
                    for k in [0.24, 0.74] { let c = o1 - (o1 - o0) * k; let f = if right { h.f.right(h.w + 0.03, c + 0.75) } else { h.f.left(-0.03, c - 0.75) }; self.q(&f, FLUE[h.l.side], 0.0, 1.5, 0.0, z0, z1) }
                }
            }
            Side::House(dep, zt) => { face(o0, -dep, z0, z1.min(zt)); face(o0, o1, z0.max(zt), z1) }
        }
    }
    // ================================================================ a house
    fn house(&mut self, h: &H) {
        self.info.area += h.n as f64 * h.w * h.dep;
        match h.sh { 1 => self.flat(h), 2 => self.bow(h), _ => self.walkup(h) }
        self.garden(h);
        if h.gr == 2 { self.shop(h) }
    }
    fn sides(&mut self, h: &H, o0: f64, o1: f64, z1: f64) {
        self.party(h, false, o0, o1, 0.0, z1);
        if let Side::Open = h.east { return }
        self.party(h, true, o0, o1, 0.0, z1)
    }
    /// The open side of the last house: windows, and a bay up its middle.
    fn flank(&mut self, h: &H, z1: f64) {
        let Side::Open = h.east else { return };
        let g = h.f.right(h.w, 0.0);
        let c = (h.dep / 3.1).round().max(1.0) as usize;
        let bw = h.dep / c as f64;
        let mid = if h.dep > 6.0 { Some(c / 2) } else { None };
        let floors = if h.sh == 2 { h.n - 1 } else { h.n };
        let mut ops = vec![];
        let lo = |k: usize| h.lv[k] + h.size(k)[2];
        for k in 0..floors { for i in 0..c {
            if Some(i) == mid && k < floors.min(3) { continue }
            ops.push(Op { u: bw * (i as f64 + 0.5), z: lo(k), w: 1.05, h: h.size(k)[1] - 0.1, arch: 0, head: h.head(k), kind: K::Win })
        } }
        self.wall(h, &g, h.wall(), 0.0, h.dep, 0.0, z1, &ops);
        let line = [g.p(0.0, 0.0), g.p(h.dep, 0.0)];
        if self.m.mid() { self.band(h.trim(), &line, 0.1, h.lv[1] - 0.02, h.lv[1] + 0.2) }
        if let Some(i) = mid {
            let k = floors.min(3);
            let (u, top) = (bw * (i as f64 + 0.5), if k == h.n || k == floors { h.lv[k] - 0.5 } else { h.lv[k] - 0.1 });
            let fl: Vec<V2> = (0..k).map(|k| [lo(k), (h.size(k)[1] - 0.1).min(top - 0.3 - lo(k))]).collect();
            let ring = self.bay(h, &g, u - 1.35, u + 1.35, 0.68, false, 0.0, top, &fl, false);
            self.cap(h, &ring, top)
        }
        if self.m.mid() { let mut t = h.l.die(77); self.bed(&h.f, h.w + 0.12, h.w + 0.62, -h.dep + 0.3, -h.dep * 0.62, PAV, 0.7, &mut t); self.bed(&h.f, h.w + 0.12, h.w + 0.62, -h.dep * 0.36, -0.3, PAV, 0.7, &mut t) }
    }
    /// A bay window from b0 to b1 that stands out by pr: round (posts and panes by turns) or with three sides. `fl`: sill
    /// and height of its windows, floor by floor.
    #[allow(clippy::too_many_arguments)]
    fn bay(&mut self, h: &H, f: &Fr, b0: f64, b1: f64, pr: f64, round: bool, z0: f64, z1: f64, fl: &[V2], low: bool) -> Vec<V2> {
        let w = b1 - b0;
        let c = (pr * 0.85).min(w * 0.26);
        let cuts: Vec<f64> = if round && self.m.mid() { let (p, q) = (0.09, 0.64 / 3.0); vec![0.0, p, p + q, 2.0 * p + q, 2.0 * (p + q), 3.0 * p + 2.0 * q, 3.0 * (p + q), 1.0] } else { vec![0.0, 0.27, 0.73, 1.0] };
        let ring: Vec<V2> = if round {
            let r = (w * w / 4.0 + pr * pr) / (2.0 * pr);
            let g = (w / 2.0 / r).asin();
            cuts.iter().map(|t| { let a = g * (2.0 * t - 1.0); f.p((b0 + b1) / 2.0 + r * a.sin(), r * a.cos() - (r - pr)) }).collect()
        } else { vec![f.p(b0, 0.0), f.p(b0 + c, pr), f.p(b1 - c, pr), f.p(b1, 0.0)] };
        for (i, e) in ring.windows(2).enumerate() {
            let (g, l) = between(e[0], e[1]);
            let mut ops = vec![];
            let many = if round { if ring.len() == 8 { i % 2 } else { 1 } } else if i != 1 { (l > 0.85) as usize } else if l > 2.6 { 2 } else { 1 };
            for (k, q) in fl.iter().enumerate() { for j in 0..many {
                let room = l / many as f64;
                let ow = if round && ring.len() == 8 { l - 0.1 } else if round { l * 0.6 } else { (room - 0.42).clamp(0.45, 1.25) };
                ops.push(Op { u: room * (j as f64 + 0.5), z: q[0], w: ow, h: q[1], arch: 0, head: if round { 0 } else { 6 }, kind: if low && k == 0 { K::Low } else { K::Win } })
            } }
            self.wall(h, &g, h.wall(), 0.0, l, z0, z1, &ops)
        }
        ring
    }
    /// the flat top of a bay: a moulding, lead, a low iron rail
    fn cap(&mut self, h: &H, ring: &[V2], z: f64) {
        if self.m.mid() { self.band(h.trim(), ring, 0.16, z - 0.24, z) }
        let p: Vec<V3> = ring.iter().map(|p| at(*p, z + 0.02)).collect();
        self.m.poly("Lead", &p);
        if self.m.l == 2 { return }
        let gap = if self.m.near() { 0.24 } else { 0.0 };
        for e in ring.windows(2) { self.rail(at(e[0], z + 0.03), at(e[1], z + 0.03), 0.55, gap) }
    }
    // ---------------------------------------------------------------- 1: the stoop house
    fn flat(&mut self, h: &H) {
        let f = h.f;
        let db = h.db();
        let mut ops: Vec<Op> = vec![];
        for k in 0..h.n {
            let [w, wh, sill] = h.size(k);
            for i in 0..h.nb {
                if k == 0 && (h.gr != 1 || i == db) { continue }
                ops.push(Op { u: h.bay(i), z: h.lv[k] + sill, w, h: wh, arch: 0, head: h.head(k), kind: K::Win })
            }
        }
        if h.gr == 1 {
            let zp = h.lv[0];
            if zp > 1.2 { for i in 0..h.nb { if i != db { ops.push(Op { u: h.bay(i), z: 0.42, w: h.size(1)[0], h: zp - 0.75, arch: 0, head: 0, kind: K::Low }) } } }
            ops.push(Op { u: h.bay(db), z: zp, w: 1.3, h: 3.05, arch: 0, head: 2, kind: K::Door })
        }
        if h.gr == 3 { ops.push(Op { u: h.bay(db), z: h.lv[0], w: 1.25, h: 2.75, arch: 0, head: 1, kind: K::Door }) }
        self.wall(h, &f, h.wall(), 0.0, h.w, h.foot(), h.zf + 0.1, &ops);
        let line = [f.p(0.0, 0.0), f.p(h.w, 0.0)];
        if h.gr == 1 && self.m.mid() { self.band(h.trim(), &line, 0.1, h.lv[0] - 0.22, h.lv[0] - 0.02) }
        if h.gr != 2 && self.m.mid() { self.band(h.trim(), &line, 0.12, h.lv[1] - 0.02, h.lv[1] + 0.2) }
        self.hand(h);
        self.cornice(h, h.open(h.dep));
        self.sides(h, -h.dep, 0.0, h.zr + PP);
        self.flank(h, h.zf + 0.1);
        self.rear(h);
        self.roof(h, -h.dep, -0.36);
        if h.gr != 2 { self.info.doors.push(f.p(h.bay(db), 0.0)) }
        if h.gr == 1 { self.stoop(h, h.bay(db)) }
        if h.gr == 3 { self.yard(h, h.bay(db), true) }
    }
    // ---------------------------------------------------------------- 2: the bow front
    fn bow(&mut self, h: &H) {
        let (f, w, ze) = (h.f, h.w, h.ze());
        let strip = (w * if h.nb == 2 { 0.44 } else { 0.35 }).max(1.95);
        let bw = (w - strip - 0.24).min(5.4);
        let (b0, b1) = if h.l.flip { (0.24, 0.24 + bw) } else { (w - 0.24 - bw, w - 0.24) };
        let (s0, s1) = if h.l.flip { (b1, w) } else { (0.0, b0) };
        let ud = (s0 + s1) / 2.0;
        let round = h.l.round && bw > 3.4;
        let pr = (h.s - 0.4).clamp(0.45, if round { 0.95 } else { 1.05 });
        let k0 = if h.gr == 2 { 1 } else { 0 };
        let (foot, walls) = (h.foot(), h.n - 1);
        // the strip with the door, a window over it on every floor
        let mut ops = vec![];
        for k in k0..walls {
            let [_, wh, sill] = h.size(k);
            if k > 0 { ops.push(Op { u: ud, z: h.lv[k] + sill, w: (strip * 0.44).min(1.15), h: wh, arch: if k + 1 == walls { 2 } else { 0 }, head: if k + 1 == walls { 5 } else { h.head(k) }, kind: K::Win }) }
        }
        if h.gr != 2 { let hh = if h.gr == 1 { 3.05 } else { 2.75 }; ops.push(Op { u: ud, z: h.lv[0], w: 1.2, h: hh, arch: 2, head: 5, kind: K::Door }); self.info.doors.push(f.p(ud, 0.0)) }
        self.wall(h, &f, h.wall(), s0, s1, foot, ze + 0.1, &ops);
        let (e0, e1) = if h.l.flip { (0.0, b0) } else { (b1, w) };
        self.wall(h, &f, h.wall(), e0, e1, foot, ze + 0.1, &[]);
        // the bay
        let mut line = vec![f.p(0.0, 0.0)];
        let mut ring = vec![];
        if walls > k0 {
            let low = h.gr == 1 && h.lv[0] > 1.2;
            let mut fl: Vec<V2> = (k0..walls).map(|k| { let q = h.size(k); [h.lv[k] + q[2], q[1]] }).collect();
            if low { fl.insert(0, [0.42, h.lv[0] - 0.75]) }
            ring = self.bay(h, &f, b0, b1, pr, round, foot, ze + 0.1, &fl, low);
            line.extend(&ring);
        }
        line.push(f.p(w, 0.0));
        if self.m.mid() {
            if h.gr == 1 { self.band(h.trim(), &line, 0.1, h.lv[0] - 0.22, h.lv[0] - 0.02) }
            for k in 1..walls { if k == 1 && h.gr != 2 || self.m.near() && k > 1 { self.band(h.trim(), &line, if k == 1 { 0.12 } else { 0.07 }, h.lv[k] - 0.02, h.lv[k] + if k == 1 { 0.2 } else { 0.12 }) } }
        }
        // the eaves
        let (cor, z) = (COR[h.l.cort], ze - 0.12);
        let near: &[V2] = &[[0.0, z], [0.1, z], [0.1, z + 0.12], [0.2, z + 0.18], [0.42, z + 0.3], [0.48, z + 0.46], [-0.06, z + 0.5]];
        let mid: &[V2] = &[[0.0, z], [0.1, z + 0.08], [0.46, z + 0.3], [0.48, z + 0.46], [-0.06, z + 0.5]];
        let far: &[V2] = &[[0.04, z], [0.46, z + 0.36], [-0.06, z + 0.5]];
        self.run(cor, &line, self.m.pick(near, mid, far), true);
        if self.m.near() { for e in line.windows(2) { let (g, l) = between(e[0], e[1]); let n = rnd(l / 0.42); for i in 0..n { let u = l * (i as f64 + 0.5) / n as f64; self.skin(&g, cor, u - 0.08, u + 0.08, 0.09, 0.36, z + 0.16, z + 0.29, "flr") } } }
        // the mansard between two brick walls, a dormer over the door
        let (zm, o1) = (z + 0.47, -ML);
        self.m.quad("Slate", f.at(0.2, 0.0, zm), f.at(w - 0.2, 0.0, zm), f.at(w - 0.2, o1, h.zr), f.at(0.2, o1, h.zr));
        self.run(cor, &[f.p(0.2, o1), f.p(w - 0.2, o1)], &[[-0.02, h.zr - 0.1], [0.12, h.zr - 0.06], [0.12, h.zr + 0.12], [-0.22, h.zr + 0.12], [-0.22, h.zr]], self.m.near());
        self.sides(h, -h.dep, 0.0, ze);
        self.flank(h, ze);
        for right in [false, true] {
            let (u0, u1) = if right { (w - 0.22, w) } else { (0.0, 0.22) };
            // (the fin that follows the slope stands free of both; behind it a plain wall up to the coping)
            let k = -ML - 0.35;
            let fin = [[0.04, ze], [0.04, ze + 0.75], [-ML + 0.05, h.zr + PP], [k, h.zr + PP], [k, ze]];
            if self.m.mid() { self.exu(&f, h.side(), &fin, u0, u1) } else {
                // (its foot and its back meet other walls: far off only what shows)
                for (u, turned) in [(u0, false), (u1, true)] { let mut p: Vec<V3> = fin.iter().map(|q| f.at(u, q[0], q[1])).collect(); if turned { p.reverse() } self.m.poly(h.side(), &p) }
                for i in 0..3 { let (a, b) = (fin[i], fin[i + 1]); self.m.quad(h.side(), f.at(u0, a[0], a[1]), f.at(u1, a[0], a[1]), f.at(u1, b[0], b[1]), f.at(u0, b[0], b[1])) }
            }
            let g = if right { f.right(w, k) } else { f.left(0.0, -h.dep) };
            self.q(&g, h.side(), 0.0, h.dep + k, 0.0, ze, h.zr + PP);
        }
        self.rear(h);
        self.roof(h, -h.dep, o1 - 0.2);
        self.dormer(h, ud, zm, 1.35, h.l.crown % 2 == 0);
        // over the bay: a dormer behind a balcony, a turret, or a gable
        let mid = (b0 + b1) / 2.0;
        let crown = if ring.is_empty() && h.l.crown == 1 { 4 } else { h.l.crown };
        if crown == 1 { self.turret(h, &ring, b0, b1, z + 0.45) } else {
            if !ring.is_empty() {
                let p: Vec<V3> = ring.iter().map(|p| at(*p, z + 0.46)).collect();
                self.m.poly("Lead", &p);
                if self.m.mid() { let gap = if self.m.near() { 0.2 } else { 0.0 }; for e in ring.windows(2) { self.rail(at(e[0], z + 0.46), at(e[1], z + 0.46), 0.75, gap) } }
            }
            if crown == 0 { if bw > 4.0 { self.dormer(h, mid - 1.05, zm, 1.45, true); self.dormer(h, mid + 1.05, zm, 1.45, true) } else { self.dormer(h, mid, zm, 1.6, true) } }
            else { self.gable(h, mid, bw.min(4.6), zm - 0.1, crown) }
        }
        if h.gr == 1 { self.stoop(h, ud) }
        if h.gr == 3 { self.yard(h, ud, false) }
    }
    /// a window with its own little roof on the slope
    fn dormer(&mut self, h: &H, u: f64, z: f64, w: f64, peak: bool) {
        let g = h.f.out(u - w / 2.0, -0.1);
        let (hh, back) = (1.8, -1.0);
        self.wall(h, &g, h.trim(), 0.0, w, z - 0.05, z + hh, &[Op { u: w / 2.0, z: z + 0.32, w: w - 0.5, h: hh - 0.5, arch: 0, head: 0, kind: K::Rear }]);
        self.skin(&g, "Slate", 0.0, w, back, 0.0, z - 0.05, z + hh, "lr");
        let e = 0.12;
        if peak {
            let r = z + hh + w * 0.42;
            self.m.poly(h.trim(), &[g.at(0.0, 0.0, z + hh), g.at(w, 0.0, z + hh), g.at(w / 2.0, 0.0, r)]);
            for (a, b) in [(-e, w / 2.0), (w + e, w / 2.0)] {
                let za = z + hh - e * 0.84;
                let p = [g.at(a, e, za), g.at(b, e, r + 0.05), g.at(b, back - 0.4, r + 0.05), g.at(a, back - 0.4, za)];
                if a < b { self.m.quad("Slate", p[0], p[1], p[2], p[3]); if self.m.mid() { self.m.quad(h.trim(), p[0], g.at(a, e, za - 0.12), g.at(b, e, r - 0.09), p[1]) } }
                else { self.m.quad("Slate", p[1], p[0], p[3], p[2]); if self.m.mid() { self.m.quad(h.trim(), g.at(a, e, za - 0.12), p[0], p[1], g.at(b, e, r - 0.09)) } }
            }
        } else { self.skin(&g, h.trim(), -e, w + e, back, e, z + hh, z + hh + 0.16, "flr"); self.lid(&g, "Lead", -e, w + e, back, e, z + hh + 0.16) }
    }
    /// the bay goes on as a turret with a steep roof
    fn turret(&mut self, h: &H, ring: &[V2], b0: f64, b1: f64, z: f64) {
        let f = h.f;
        let zt = z + 2.25;
        for (i, e) in ring.windows(2).enumerate() {
            let (g, l) = between(e[0], e[1]);
            let win = if ring.len() == 8 { i % 2 == 1 } else { true };
            let ow = if ring.len() == 8 { l - 0.14 } else { (l - 0.5).clamp(0.4, 1.4) };
            let ops = if win { vec![Op { u: l / 2.0, z: z + 0.5, w: ow, h: 1.35, arch: 0, head: 0, kind: K::Win }] } else { vec![] };
            self.wall(h, &g, h.wall(), 0.0, l, z, zt, &ops)
        }
        let back = -1.15;
        self.skin(&f, h.wall(), b0, b1, back, 0.0, z - 0.3, zt, "lrk");
        let mut all = ring.to_vec();
        all.push(f.p(b1, back)); all.push(f.p(b0, back));
        if self.m.mid() { self.band(COR[h.l.cort], ring, 0.16, zt - 0.2, zt) }
        let c = f.p((b0 + b1) / 2.0, -0.12);
        let wide: Vec<V2> = all.iter().map(|p| lerp2(c, *p, 1.13)).collect();
        let up = (b1 - b0) * if h.l.stone { 0.72 } else { 0.52 };
        self.hat("Slate", &wide, zt - 0.02, at(c, zt + up));
        if self.m.near() { self.lathe("Iron", c, &[[0.05, zt + up - 0.1], [0.09, zt + up + 0.15], [0.0, zt + up + 0.8]], 5, 0.0) }
    }
    /// A gable of brick or stone in front of its own small roof: 2 stepped, 3 round, 4 pointed.
    fn gable(&mut self, h: &H, u: f64, w: f64, z: f64, kind: usize) {
        let f = h.f;
        let g = f.out(u - w / 2.0, 0.0);
        let zs = z + 2.05;
        let many = if w > 3.0 { 2 } else { 1 };
        let step = (w * 0.36).min(1.5);
        let ops: Vec<Op> = (0..many).map(|i| Op { u: w / 2.0 + (i as f64 - (many - 1) as f64 / 2.0) * step, z: z + 0.12, w: step.min(1.3) - 0.34, h: 1.85, arch: 0, head: if self.m.near() { 1 } else { 0 }, kind: K::French }).collect();
        self.wall(h, &g, h.wall(), 0.0, w, z - 0.1, zs, &ops);
        // its outline over the windows, on both sides, and the stone along it
        let half: Vec<V2> = match kind {
            2 => vec![[0.0, zs + 0.35], [w * 0.13, zs + 0.35], [w * 0.13, zs + 0.95], [w * 0.27, zs + 0.95], [w * 0.27, zs + 1.55], [w * 0.4, zs + 1.55], [w * 0.4, zs + 2.1]],
            3 => { let mut p = vec![[0.0, zs + 0.45], [w * 0.1, zs + 0.45], [w * 0.17, zs + 0.7], [w * 0.2, zs + 1.05]]; let k = self.m.pick(4, 3, 2); for i in 1..=k { let a = PI / 2.0 * i as f64 / k as f64; p.push([w * 0.5 - w * 0.3 * a.cos(), zs + 1.05 + w * 0.2 * a.sin()]) } p.pop(); p.push([w * 0.5 - 0.02, zs + 1.05 + w * 0.2]); p }
            _ => vec![[-0.06, zs - 0.05], [-0.06, zs + 0.3], [w * 0.06, zs + 0.3], [w * 0.5 - 0.02, zs + 0.3 + w * 0.52]],
        };
        let mut pts = vec![[w - half[0][0], zs - if kind == 4 { 0.05 } else { 0.0 }]];
        pts.extend(half.iter().rev().map(|p| [w - p[0], p[1]]).rev().skip(if kind == 4 { 1 } else { 0 }));
        pts.extend(half.iter().rev());
        pts.push([half[0][0], zs - if kind == 4 { 0.05 } else { 0.0 }]);
        pts.dedup_by(|a, b| (a[0] - b[0]).abs() + (a[1] - b[1]).abs() < 1e-6);
        self.exo(&g, h.wall(), h.trim(), &pts, -0.34, 0.0, true);
        self.skin(&g, h.side(), 0.0, w, -0.34, 0.0, z - 0.1, zs, "lrk");
        if self.m.mid() {
            self.band(h.trim(), &[g.p(0.0, 0.0), g.p(w, 0.0)], 0.09, zs + 0.12, zs + 0.28);
            // a round window in its head
            let (c, r) = ([w / 2.0, zs + 0.95], 0.34);
            let ring = |k: f64, o: f64| -> Vec<V3> { (0..8).map(|i| { let a = PI * i as f64 / 4.0 + 0.39; g.at(c[0] + r * k * a.cos(), o, c[1] + r * k * a.sin()) }).collect() };
            self.m.poly(h.trim(), &ring(1.5, 0.04)); self.m.poly("Dark", &ring(1.0, 0.07));
        }
        // the roof behind it
        let (zb, zr, b1, b2) = (zs + 0.1, zs + 0.1 + (w * 0.5).min(1.75), -2.0, -3.3f64.min(h.dep * 0.6));
        let (a, b, c, d) = (g.at(0.05, -0.3, zb), g.at(w - 0.05, -0.3, zb), g.at(w - 0.05, b2, zb), g.at(0.05, b2, zb));
        let (r1, r2) = (g.at(w / 2.0, -0.3, zr), g.at(w / 2.0, b1, zr));
        self.m.quad("Slate", b, c, r2, r1); self.m.quad("Slate", d, a, r1, r2); self.m.poly("Slate", &[c, d, r2]);
        self.skin(&g, "Slate", 0.05, w - 0.05, b2, -0.3, z, zb, "lrk")
    }
    // ---------------------------------------------------------------- 3: the walk-up
    fn walkup(&mut self, h: &H) {
        let (f, w) = (h.f, h.w);
        let centre = h.gr == 1 && h.nb > 2;
        let ud = if centre { w / 2.0 } else { h.bay(h.db()) };
        let mut ops = vec![];
        for k in 0..h.n {
            let [ww, wh, sill] = h.size(k);
            for i in 0..h.nb {
                if k == 0 && (h.gr != 1 || (h.bay(i) - ud).abs() < h.bw() * 0.9) { continue }
                let wide = if h.nb % 2 == 1 && i == h.nb / 2 { 1.15 } else { 1.0 };
                ops.push(Op { u: h.bay(i), z: h.lv[k] + sill, w: ww * wide, h: wh.min(2.1) - 0.15, arch: if k + 1 == h.n && h.l.round { 1 } else { 0 }, head: if k == 0 || k + 1 == h.n { 1 } else { [1, 1, 2, 3, 4][(h.l.head as usize + (k % 2) * (h.l.stone as usize)) % 5] }, kind: K::Win })
            }
        }
        if h.gr != 2 { ops.push(Op { u: ud, z: h.lv[0], w: 1.35, h: 2.75, arch: 0, head: 1, kind: K::Door }); self.info.doors.push(f.p(ud, 0.0)) }
        self.wall(h, &f, h.wall(), 0.0, w, h.foot(), h.zf + 0.1, &ops);
        let line = [f.p(0.0, 0.0), f.p(w, 0.0)];
        if self.m.mid() { if h.gr != 2 { self.band(h.trim(), &line, 0.14, h.lv[1] - 0.02, h.lv[1] + 0.22) } if h.n > 3 { self.band(h.trim(), &line, 0.08, h.lv[h.n - 1] - 0.02, h.lv[h.n - 1] + 0.14) } }
        let courts = h.dep >= 11.0 && w >= 5.4 && !h.under;
        self.cornice(h, h.open(h.dep * if courts { 0.36 } else { 1.0 }));
        // the raised middle of its cornice
        let (cw, zc, cor) = ((w * 0.42).min(3.4), h.zt + 0.02, COR[h.l.cort]);
        let (a, b) = (w / 2.0 - cw / 2.0, w / 2.0 + cw / 2.0);
        let mut pts = vec![[a, zc - 0.3], [b, zc - 0.3], [b, zc + 0.32]];
        match h.l.crown % 3 { 0 => { for i in 1..self.m.pick(6, 4, 3) { let g = PI * i as f64 / self.m.pick(6.0, 4.0, 3.0); pts.push([w / 2.0 + cw / 2.0 * g.cos(), zc + 0.32 + 0.6 * g.sin()]) } } 1 => pts.push([w / 2.0, zc + 1.0]), _ => pts.extend([[b - 0.4, zc + 0.32], [b - 0.4, zc + 0.8], [a + 0.4, zc + 0.8], [a + 0.4, zc + 0.32]]) }
        pts.push([a, zc + 0.32]);
        self.exo(&f, cor, cor, &pts, 0.12, 0.5, true);
        if self.m.near() { self.skin(&f, h.trim(), a + 0.55, b - 0.55, 0.5, 0.55, zc + 0.02, zc + 0.36, "flrt"); for u in [0.22, w - 0.22] { self.skin(&f, cor, u - 0.18, u + 0.18, 0.2, 0.6, zc - 0.1, zc + 0.5, "flrkt") } }
        // the body, drawn in on both sides by light courts
        let top = h.zr + PP;
        let cwd = cl(w * 0.15, 0.85, 1.3);
        if courts {
            let (c0, c1) = (-h.dep * 0.36, -h.dep * 0.70);
            self.sides(h, -h.dep, c1, top); self.sides(h, c0, 0.0, top);
            let open = matches!(h.east, Side::Open);
            if open { for (x, y) in [(0.0, -c0), (-c1, h.dep + c1)] { let g = f.right(w, -x); let c = if y > 5.2 { 2 } else { 1 }; let ops: Vec<Op> = (0..h.n * c).map(|i| Op { u: y * ((i % c) as f64 + 0.5) / c as f64, z: h.lv[i / c] + 0.7, w: 1.05, h: 1.7, arch: 0, head: 1, kind: K::Win }).collect(); self.wall(h, &g, h.wall(), 0.0, y, 0.0, if x == 0.0 { h.zf + 0.1 } else { top }, &ops) } }
            for (g, x) in [(f.left(cwd, c1), 0.0), (f.right(w - cwd, c0), w - cwd)] {
                let l = c0 - c1;
                let nw = if l > 5.0 { 2 } else { 1 };
                let mut ops = vec![];
                if self.m.l == 2 { for i in 0..nw { let u = l * (i as f64 + 0.5) / nw as f64; self.q(&g, "WinM", u - 0.45, u + 0.45, 0.05, h.lv[0] + 0.8, h.lv[h.n] - 0.8) } } else { for k in 0..h.n { for i in 0..nw { ops.push(Op { u: l * (i as f64 + 0.5) / nw as f64, z: h.lv[k] + 0.8, w: 0.9, h: 1.5, arch: 0, head: 0, kind: K::Rear }) } } }
                let top = if self.m.l == 2 { h.zr } else { top };
                self.wall(h, &g, h.side(), 0.0, l, 0.0, if self.m.l == 2 { top } else { top - 0.1 }, &ops);
                let k = f.back(x + cwd, c0);
                self.q(&k, h.side(), 0.0, cwd, 0.0, 0.0, top);
                self.q(&f.out(x, c1), h.side(), 0.0, cwd, 0.0, 0.0, top);
            }
            self.rear(h);
            self.roof3(h, Some([c0, c1, cwd]))
        } else { self.sides(h, -h.dep, 0.0, top); self.flank(h, h.zf + 0.1); self.rear(h); self.roof3(h, None) }
        self.escape(h);
        if h.gr == 1 { self.stoop(h, ud) }
        if h.gr == 3 { self.yard(h, ud, true) }
    }
    /// the iron fire escape down its front: a balcony on every floor, steep stairs between, a ladder to the roof
    fn escape(&mut self, h: &H) {
        if h.n < 3 { return }
        let f = h.f;
        // (between the lines of whole bays)
        let c = if h.nb % 2 == 0 { h.w / 2.0 } else { h.bay(h.nb / 2) };
        let half = if h.nb == 2 { h.bw() * 0.78 } else if h.nb % 2 == 0 { h.bw() * 0.98 } else { h.bw() * 1.02 }.min(2.1);
        let (a, b, p) = (c - half, c + half, 0.98);
        for k in 1..h.n {
            let z = h.lv[k] + 0.32;
            let left = k % 2 == 0;
            if self.m.l == 2 { self.skin(&f, "VeilF", a, b, p, p, z, z + 0.85, "fk"); self.lid(&f, "VeilF", a, b, 0.0, p, z); continue }
            let near = self.m.near();
            self.skin(&f, "Iron", a, b, 0.02, p, z - 0.09, z, if near { "flr" } else { "f" }); self.skin(&f, "Grate", a, b, 0.02, p, z - 0.09, z, "tu");
            if near {
                for q in [a + 0.12, b - 0.12] { self.beam("Iron", f.at(q, 0.02, z - 0.75), f.at(q, p - 0.15, z - 0.08), 0.05, 0.05) }
                self.rails(&f, &[[a, 0.02], [a, p], [b, p], [b, 0.02]], z, 0.88, 0.2);
            } else {
                for (q0, q1) in [(z + 0.76, z + 0.88), (z + 0.36, z + 0.46)] { self.skin(&f, "Iron", a, b, p, p, q0, q1, "f") }
                let n = 5; for i in 0..=n { let u = a + 0.05 + (b - a - 0.1) * i as f64 / n as f64; self.skin(&f, "Iron", u - 0.05, u + 0.05, p, p, z, z + 0.8, "f") }
                for u in [a, b] { self.skin(&f, "Veil", u, u, 0.02, p, z, z + 0.86, "lr") }
            }
            // the stair up to the next one
            let (zn, x0, x1) = (if k + 1 < h.n { h.lv[k + 1] + 0.32 } else { continue }, a + 0.45, b - 0.45);
            let (u0, u1) = if left { (x0, x1) } else { (x1, x0) };
            let (s0, s1) = (0.42, 0.86);
            if near {
                for s in [s0, s1] { self.beam("Iron", f.at(u0, s, z), f.at(u1, s, zn), 0.05, 0.14) }
                let n = 9; for i in 1..n { let t = i as f64 / n as f64; let u = u0 + (u1 - u0) * t; let zz = z + (zn - z) * t; self.skin(&f, "Iron", u - 0.12, u + 0.12, s0, s1, zz, zz + 0.03, "tuf") }
                self.beam("Iron", f.at(u0, s1, z + 0.85), f.at(u1, s1, zn + 0.6), 0.04, 0.05);
            } else {
                let q = [f.at(u0, s1, z), f.at(u1, s1, zn), f.at(u1, s0, zn), f.at(u0, s0, z)];
                self.m.quad("Iron", q[0], q[1], q[2], q[3]); self.m.quad("Iron", q[3], q[2], q[1], q[0]);
                let q = [f.at(u0, s1, z), f.at(u1, s1, zn), f.at(u1, s1, zn + 0.16), f.at(u0, s1, z + 0.16)];
                if u0 < u1 { self.m.quad("Iron", q[0], q[1], q[2], q[3]) } else { self.m.quad("Iron", q[1], q[0], q[3], q[2]) }
            }
        }
        if !self.m.near() { return }
        // the drop ladder, and the one over the cornice
        let z1 = h.lv[1] + 0.3;
        let zt = h.zt + 0.7;
        for (u, z0, z2, o) in [(a + 0.5, z1 - if h.gr == 2 { 0.05 } else { 1.6 }, z1 + if h.gr == 2 { 1.9 } else { 0.5 }, p + 0.03), (b - 0.5, h.lv[h.n - 1] + 0.32, zt, 0.92)] {
            for k in [-0.2, 0.2] { self.skin(&f, "Iron", u + k - 0.02, u + k + 0.02, o, o + 0.04, z0, z2, "flrk") }
            let n = rnd((z2 - z0) / 0.34); for i in 0..n { let z = z0 + 0.15 + i as f64 * 0.34; self.skin(&f, "Iron", u - 0.2, u + 0.2, o + 0.02, o + 0.02, z, z + 0.035, "fk") }
        }
    }
    /// what one builder does and the next does not: flat pilasters at both ends, a band under every row of windows, panels
    fn hand(&mut self, h: &H) {
        if self.m.l == 2 && h.l.crown != 4 { return }
        let (f, z0, z1) = (h.f, h.lv[1] + 0.2, h.zf);
        match h.l.crown {
            0 | 3 => for (a, b) in [(0.0, 0.36), (h.w - 0.36, h.w)] { self.skin(&f, h.trim(), a, b, 0.0, 0.07, z0, z1, "flr"); if self.m.near() { self.skin(&f, h.trim(), a - 0.0, b + 0.0, 0.0, 0.12, z1 - 0.35, z1 - 0.2, "flrtu") } },
            1 => for k in 2..h.n { let z = h.lv[k] + h.size(k)[2] - 0.14; self.skin(&f, h.trim(), 0.0, h.w, 0.0, 0.06, z - 0.12, z + 0.1, if self.m.near() { "flrtu" } else { "flr" }) },
            2 => for k in 1..h.n { let [w, _, sill] = h.size(k); if sill < 0.5 { continue } for i in 0..h.nb { let u = h.bay(i); self.skin(&f, h.trim(), u - w / 2.0, u + w / 2.0, 0.0, 0.05, h.lv[k] + if k == 1 { 0.26 } else { 0.06 }, h.lv[k] + sill - 0.2, if self.m.near() { "flrt" } else { "f" }) } },
            4 => {
                // shutters folded back against the wall
                let mat = ["DoorA", "DoorC", "DoorE", "DoorA", "DoorC"][h.l.door];
                for k in 1..h.n { let [w, wh, sill] = h.size(k); for i in 0..h.nb { let u = h.bay(i); for q in [u - w * 0.78, u + w * 0.78] { let z = h.lv[k] + sill;
                    // (far off: a plain strip beside the pane)
                    if self.m.l == 2 { let (a, b) = if q < u { (u - w * 1.02, u - w / 2.0 - 0.12) } else { (u + w / 2.0 + 0.12, u + w * 1.02) }; self.q(&f, mat, a.max(0.17), b.min(h.w - 0.17), 0.04, z, z + wh); continue }
                    self.skin(&f, mat, q - w * 0.24, q + w * 0.24, 0.0, 0.07, z, z + wh, if self.m.near() { "flrt" } else if i == 0 && q < u { "fl" } else if i + 1 == h.nb && q > u { "fr" } else { "f" }) } } }
            }
            _ => {}
        }
    }
    /// the crown of a flat front: frieze, brackets, a deep hood
    fn cornice(&mut self, h: &H, round: f64) {
        let (f, mat, z, t) = (h.f, COR[h.l.cort], h.zf, h.zt - h.zf);
        let p = 0.78;
        let mut line = vec![f.p(0.0, 0.0), f.p(h.w, 0.0)];
        if round > 0.0 { line.push(f.p(h.w, -round)) } // (it goes on round the open side of a last house)
        let near: &[V2] = &[[0.0, z], [0.13, z], [0.13, z + 0.1], [0.07, z + 0.12], [0.07, z + t * 0.52], [0.2, z + t * 0.6], [p - 0.08, z + t * 0.68], [p - 0.04, z + t * 0.84], [p + 0.06, z + t], [0.0, z + t + 0.07]];
        let far: &[V2] = &[[0.0, z], [0.08, z], [0.08, z + t * 0.55], [p - 0.06, z + t * 0.68], [p + 0.05, z + t], [0.0, z + t + 0.07]];
        self.run(mat, &line, if self.m.near() { near } else { far }, true);
        // the parapet behind the hood, in the house's own stone
        let zp = h.zt + 0.34;
        self.run(h.trim(), &line, &[[0.0, z + t], [0.0, zp], [-0.36, zp], [-0.36, h.zr]], true);
        if h.sh == 1 { self.crest(h, z + t, p) }
        if !self.m.near() { return }
        if round > 0.0 { let g = f.right(h.w, 0.0); let n = rnd(round / 1.6).max(1); for i in 0..=n { let u = 0.2 + (round - 0.4) * i as f64 / n as f64; self.exu(&g, mat, &[[0.06, z + 0.06], [0.3, z + t * 0.3], [p - 0.18, z + t * 0.6 + 0.09], [0.06, z + t * 0.6 + 0.09]], u - 0.08, u + 0.08) } }
        let n = rnd(h.w / 1.25).max(3);
        let zb = z + t * 0.6;
        for i in 0..=n {
            let u = 0.16 + (h.w - 0.32) * i as f64 / n as f64;
            if h.l.cor == 2 && i > 0 && i < n { continue }
            let k = if h.l.cor == 1 && i > 0 && i < n { 0.17 } else { 0.0 };
            for q in if k > 0.0 { vec![-k, k] } else { vec![0.0] } { self.exu(&f, mat, &[[0.06, z + 0.06], [0.24, z + 0.16], [0.3, z + t * 0.38], [p - 0.18, zb + 0.02], [p - 0.18, zb + 0.09], [0.06, zb + 0.09]], u + q - 0.08, u + q + 0.08) }
            if h.l.cor == 4 && i < n { let v = u + (h.w - 0.32) / n as f64; self.skin(&f, h.trim(), u + 0.24, v - 0.24, 0.0, 0.1, z + 0.2, z + t * 0.48, "flrtu") }
        }
        if h.l.cor == 2 { let k = rnd(h.w / 0.36); for i in 0..k { let u = 0.36 + (h.w - 0.72) * (i as f64 + 0.5) / k as f64; self.skin(&f, mat, u - 0.08, u + 0.08, 0.07, 0.24, z + t * 0.38, z + t * 0.54, "flru") } }
    }
    /// What stands on the cornice of a flat front, so that a row has no one straight edge: a low round or pointed head over
    /// its middle, or a block at both ends.
    fn crest(&mut self, h: &H, z: f64, p: f64) {
        let (f, w, cor) = (h.f, h.w, COR[h.l.cort]);
        let mid = |c: f64, k: f64| [[w / 2.0 - c, z - 0.05], [w / 2.0 + c, z - 0.05], [w / 2.0 + c, z + k], [w / 2.0 - c, z + k]];
        match h.l.cor {
            0 | 3 => {
                let c = (w * 0.24).min(1.9);
                let mut pts = mid(c, 0.4).to_vec();
                let top = pts.pop().unwrap();
                if h.l.cor == 0 { pts.push([w / 2.0, z + 1.15]) } else { let n = self.m.pick(6, 4, 3); for i in 1..n { let g = PI * i as f64 / n as f64; pts.push([w / 2.0 + c * g.cos(), z + 0.4 + 0.72 * g.sin()]) } }
                pts.push(top);
                self.exo(&f, cor, cor, &pts, -0.1, p - 0.2, true);
                if self.m.near() { self.skin(&f, h.trim(), w / 2.0 - c * 0.55, w / 2.0 + c * 0.55, p - 0.2, p - 0.14, z + 0.12, z + 0.42, "flrt") }
            }
            1 => for (a, b) in [(0.0, 0.5), (w - 0.5, w)] {
                self.skin(&f, cor, a, b, -0.1, p - 0.05, z, z + 0.62, "flrkt");
                if self.m.near() { self.skin(&f, h.trim(), a + 0.12, b - 0.12, p - 0.05, p, z + 0.12, z + 0.5, "flrt") }
            },
            _ => {}
        }
    }
    /// The wing behind a house: from u0 to u1, how deep, how many floors.
    fn wing(&self, h: &H) -> Option<(f64, f64, f64, usize)> {
        let yard = h.back - h.dep;
        let nb = rnd(h.w / 2.6).max(1);
        if h.sh == 3 || yard < 3.3 || nb < 2 { return None }
        let wide = h.w * nb.div_ceil(2) as f64 / nb as f64;
        let deep = cl(yard * (0.34 + 0.2 * h.l.wing), 1.6, 4.8);
        let floors = if h.n < 3 { 1 } else { 1 + (h.l.die(3).f() < 0.6) as usize };
        Some(if h.l.flip { (0.0, wide, deep, floors) } else { (h.w - wide, h.w, deep, floors) })
    }
    /// The back of a house: brick, plain windows, a wing with a terrace on it.
    fn rear(&mut self, h: &H) {
        let (f, l) = (h.f, h.w);
        let g = f.back(l, -h.dep);
        let nb = rnd(l / 2.6).max(1);
        let wing = self.wing(h);
        let mut ops = vec![];
        for k in 0..h.n { for i in 0..nb {
            let u = l * (i as f64 + 0.5) / nb as f64;
            let own = l - u;
            let on = wing.filter(|w| own > w.0 && own < w.1);
            if on.is_some_and(|w| k < w.3) { continue }
            let door = on.is_some_and(|w| k == w.3) && i % 2 == if h.l.flip { nb % 2 } else { 0 };
            let hh = h.tall(k);
            ops.push(if door { Op { u, z: h.lv[k] + 0.12, w: 1.2, h: 2.25, arch: 0, head: 0, kind: K::Rear } }
                else { Op { u, z: h.lv[k] + 0.8, w: 1.05, h: (hh - 1.35).min(1.85), arch: 0, head: 0, kind: K::Rear } })
        } }
        let side = h.side();
        self.wall(h, &g, side, 0.0, l, 0.0, h.zr + 0.18, &ops);
        let lip = &[[0.0, h.zr + 0.02], [0.14, h.zr + 0.06], [0.14, h.zr + 0.2], [-0.2, h.zr + 0.2], [-0.2, h.zr]];
        if self.m.mid() { self.run("Coping", &[g.p(0.0, 0.0), g.p(l, 0.0)], lip, true) } else { self.run("Coping", &[g.p(0.0, 0.0), g.p(l, 0.0)], &[[0.0, h.zr + 0.2], [-0.2, h.zr + 0.2], [-0.2, h.zr]], false) }
        let Some((u0, u1, deep, nf)) = wing else { return };
        self.info.area += (u1 - u0) * deep * nf as f64;
        let (o0, z, ww) = (-h.dep - deep, h.lv[nf] - 0.08, u1 - u0);
        let mut t = h.l.die(4);
        // of brick, or of timber and glass
        let glass = t.f() < 0.4;
        let mat = if glass { ["DoorA", "SashA", "Lead"][t.n(3)] } else { side };
        let k = f.back(u1, o0);
        let mut ops = vec![];
        for q in 0..nf {
            let hh = h.tall(q);
            let n = if glass { 3 } else { 2 };
            for i in 0..n { let r = ww / n as f64; ops.push(Op { u: r * (i as f64 + 0.5), z: h.lv[q] + if glass || q == 0 { 0.15 } else { 0.8 }, w: if glass { r - 0.22 } else { 1.05f64.min(r - 0.3) }, h: if glass { hh - 0.75 } else if q == 0 { 2.5 } else { hh - 1.45 }, arch: 0, head: 0, kind: if glass { K::French } else { K::Rear } }) }
        }
        self.wall(h, &k, mat, 0.0, ww, 0.0, z + 0.12, &ops);
        // its free side has a window a floor, the other is a party wall
        let (free, shut) = if h.l.flip { (f.right(u1, -h.dep), f.left(u0, o0)) } else { (f.left(u0, o0), f.right(u1, -h.dep)) };
        let ops: Vec<Op> = if deep > 1.9 { (0..nf).map(|q| Op { u: deep / 2.0, z: h.lv[q] + 0.8, w: 0.95, h: h.tall(q) - 1.45, arch: 0, head: 0, kind: K::Rear }).collect() } else { vec![] };
        self.wall(h, &free, mat, 0.0, deep, 0.0, z + 0.12, &ops);
        self.q(&shut, side, 0.0, deep, 0.0, 0.0, z + 0.12);
        // the terrace on it
        let floor = t.of(&["RoofT", "RoofW", "RoofW", "Path"]);
        self.lid(&f, floor, u0, u1, o0, -h.dep, z + 0.06);
        if self.m.mid() { self.run("Coping", &[k.p(0.0, 0.0), k.p(ww, 0.0)], &[[0.0, z], [0.1, z], [0.1, z + 0.18], [-0.16, z + 0.18], [-0.16, z + 0.06]], true) }
        if self.m.mid() { let e = 0.06; self.rails(&f, &[[u0 + e, -h.dep - 0.05], [u0 + e, o0 + e], [u1 - e, o0 + e], [u1 - e, -h.dep - 0.05]], z + 0.06, 1.05, 0.2) }
        if self.m.l == 2 { self.lid(&f, "BedF", u0 + 0.25, u1 - 0.25, o0 + 0.2, o0 + 0.75, z + 0.16) } else { self.trough(&f, "Wood", u0 + 0.25, u1 - 0.25, o0 + 0.25, o0 + 0.65, z + 0.06, 0.4, &mut t) }
        if deep > 2.6 { self.table(&f, (u0 + u1) / 2.0, o0 + deep * 0.62, z + 0.06, t.f() < 0.35, &mut t) }
    }
    /// a table and chairs, perhaps under a parasol
    fn table(&mut self, f: &Fr, u: f64, o: f64, z: f64, shade: bool, t: &mut Dice) {
        let t = &mut t.own();
        let cloth = t.of(&["Cloth", "AwnA", "Cloth2", "AwnB", "Cloth"]);
        let turn = t.f();
        if shade && self.m.mid() {
            let c = f.p(u, o);
            self.lathe(cloth, c, &[[1.15, z + 2.15], [0.0, z + 2.65]], 6, turn);
            if self.m.near() { let mut p = ngon(c[0], c[1], 1.15, 6, turn); p.reverse(); let p: Vec<V3> = p.iter().map(|q| at(*q, z + 2.15)).collect(); self.m.poly(cloth, &p); self.skin(f, "Wood", u - 0.03, u + 0.03, o - 0.03, o + 0.03, z, z + 2.3, "flrk") }
        }
        if !self.m.near() { return }
        self.skin(f, "Wood", u - 0.42, u + 0.42, o - 0.42, o + 0.42, z + 0.7, z + 0.75, "flrktu");
        self.skin(f, "Iron", u - 0.05, u + 0.05, o - 0.05, o + 0.05, z, z + 0.7, "flrk");
        for k in [-1.0, 1.0] {
            let c = u + k * 0.78;
            self.skin(f, "Iron", c - 0.2, c + 0.2, o - 0.2, o + 0.2, z + 0.4, z + 0.45, "flrkt");
            let b = c + k * 0.2;
            self.skin(f, "Iron", b - 0.02, b + 0.02, o - 0.2, o + 0.2, z + 0.05, z + 0.85, "flrkt")
        }
    }
    /// the back garden: a terrace, a lawn, beds, a tree, a fence round it
    fn garden(&mut self, h: &H) {
        let f = h.f;
        let (o0, o1) = (-h.back, -h.dep);
        let deep = o1 - o0;
        if deep < 1.2 { return }
        let mut t = h.l.die(5);
        let wing = self.wing(h);
        let e = 0.05;
        let from = o1 - wing.map_or(0.0, |w| w.2);
        let left = from - o0;
        let z = PAV + 0.03;
        let kind = t.n(4);
        if left > 2.2 {
            let g = from - (left * 0.3).min(2.2);
            self.lid(&f, ["RoofT", "Path", "RoofW", "Path"][kind], e, h.w - e, g, from, z);
            let k = if self.m.mid() { 0.75 } else { 0.1 };
            self.lid(&f, if kind == 3 { "Gravel" } else { "Lawn" }, e + k, h.w - e - k, o0 + k + 0.05, g, z);
            for (u0, u1) in [(e + 0.1, e + 0.7), (h.w - e - 0.7, h.w - e - 0.1)] { if self.m.mid() { self.bed(&f, u0, u1, o0 + 0.2, g, z, 0.8, &mut t) } else { t.own(); } }
            let r = (left * 0.3).min(h.w * 0.26).min(2.0);
            let u = if t.f() < 0.5 { r + 0.5 } else { h.w - r - 0.5 };
            self.tree(f.p(u, o0 + r + 0.35), t.u(4.6, 6.6), r, &mut t);
            if left > 6.0 && t.f() < 0.7 { let u = h.w - u; self.tree(f.p(u, o0 + left * 0.42), t.u(3.0, 4.4), r * 0.72, &mut t) }
        } else if left > 0.9 { self.bed(&f, e + 0.15, h.w - e - 0.15, o0 + 0.15, o0 + 0.7, z, 1.0, &mut t) }
        // the fences: one between two houses of a lot
        let zt = PAV + 1.85;
        let fence = |b: &mut Self, p: V2, q: V2| {
            let (g, l) = between(f.p(p[0], p[1]), f.p(q[0], q[1]));
            if b.m.mid() { b.skin(&g, "Fence", 0.0, l, -0.03, 0.03, 0.0, zt, "fkt") } else { b.skin(&g, "Fence", 0.0, l, 0.0, 0.0, 0.0, zt, "fk") }
            if b.m.near() { let n = rnd(l / 2.2).max(1); for i in 0..=n { let u = 0.06 + (l - 0.12) * i as f64 / n as f64; b.skin(&g, "Fence", u - 0.06, u + 0.06, -0.08, 0.08, 0.0, zt + 0.12, "fklrt") } }
        };
        let last = !matches!(h.east, Side::House(..));
        let end = if matches!(h.east, Side::Open) { h.w + 0.68 } else { h.w - e };
        fence(self, [e, o0 + e], [e, o1]);
        if last { fence(self, [h.w - e, o1], [h.w - e, o0 + e]) }
        fence(self, [end, o0 + e], [e, o0 + e]);
    }
    // ---------------------------------------------------------------- roofs
    /// A brick stack on a party wall with its pots.
    #[allow(clippy::too_many_arguments)]
    fn stack(&mut self, h: &H, u: f64, o: f64, l: f64, z: f64, up: f64, t: &mut Dice) {
        let t = &mut t.own();
        let (f, w) = (h.f, 0.56);
        let u = if u < h.w / 2.0 { 0.0 } else { h.w - w };
        self.skin(&f, h.side(), u, u + w, o - l / 2.0, o + l / 2.0, z, z + up, "flrkt");
        if self.m.l == 2 { return }
        self.skin(&f, "Coping", u - 0.0, u + w, o - l / 2.0 - 0.07, o + l / 2.0 + 0.07, z + up - 0.22, z + up - 0.02, "flrkt");
        self.skin(&f, h.side(), u + 0.06, u + w - 0.06, o - l / 2.0, o + l / 2.0, z + up - 0.02, z + up + 0.1, "flrkt");
        if !self.m.near() { return self.skin(&f, "Pot", u + 0.16, u + w - 0.16, o - l * 0.36, o + l * 0.36, z + up + 0.1, z + up + 0.38, "flrkt") }
        let n = rnd(l / 0.42).max(1);
        for i in 0..n { let c = f.p(u + w / 2.0, o - l / 2.0 + l * (i as f64 + 0.5) / n as f64); let k = t.u(0.4, 0.7); self.lathe("Pot", c, &[[0.13, z + up + 0.1], [0.1, z + up + 0.1 + k * 0.8], [0.13, z + up + 0.1 + k]], 5, 0.0); let p: Vec<V3> = ngon(c[0], c[1], 0.13, 5, 0.0).iter().map(|p| at(*p, z + up + 0.1 + k)).collect(); self.m.poly("Iron", &p) }
    }
    /// The hut over the stairs: a wedge that falls with them, a small house with a ridge, or a plain box under a slab.
    fn hut(&mut self, h: &H, u0: f64, u1: f64, o1: f64, l: f64, z: f64, brick: bool) {
        let f = h.f;
        let mut t = h.l.die(11);
        let (kind, lid) = (t.n(3), ["Lead", "Slate", "Tar"][t.n(3)]);
        let wall = if brick { h.side() } else { "Fence" };
        let near = self.m.near();
        let (l, hi) = if kind == 0 { (l, 2.3) } else { (l * 0.72, 2.2) };
        let o0 = o1 - l;
        let c = (u0 + u1) / 2.0;
        match kind {
            0 => {
                let p = [[-o0, z], [-o1, z], [-o1, z + 0.7], [-(o1 - l * 0.6), z + hi], [-o0, z + hi]];
                self.exo(&f.right(u1, 0.0), wall, "", &p, u0 - u1, 0.0, true);
                self.skin(&f, wall, u0, u1, o0, o1, z, z + 0.7, "f");
                self.skin(&f, wall, u0, u1, o0, o1, z, z + hi, "k");
                let (e, m) = (0.07, o1 - l * 0.6);
                self.m.quad(lid, f.at(u0 - e, o1 + e, z + 0.68), f.at(u1 + e, o1 + e, z + 0.68), f.at(u1 + e, m, z + hi + 0.06), f.at(u0 - e, m, z + hi + 0.06));
                self.lid(&f, lid, u0 - e, u1 + e, o0 - e, m, z + hi + 0.06);
                if near { self.beam("Coping", f.at(u0, o1, z + 0.75), f.at(u0, m, z + hi + 0.06), 0.16, 0.1); self.beam("Coping", f.at(u1, o1, z + 0.75), f.at(u1, m, z + hi + 0.06), 0.16, 0.1); self.skin(&f, "Coping", u0 - 0.08, u1 + 0.08, o0 - 0.08, m, z + hi - 0.04, z + hi + 0.05, "flrk") }
            }
            1 => {
                let (e, r) = (0.14, z + hi + 0.72);
                self.skin(&f, wall, u0, u1, o0, o1, z, z + hi, "flrk");
                for (g, _) in [(f.out(0.0, o1), 0), (f.back(u0 + u1, o0), 1)] { self.m.poly(wall, &[g.at(u0, 0.0, z + hi), g.at(u1, 0.0, z + hi), g.at(c, 0.0, r - 0.06)]) }
                self.m.quad(lid, f.at(u1 + e, o1 + e, z + hi - 0.1), f.at(u1 + e, o0 - e, z + hi - 0.1), f.at(c, o0 - e, r), f.at(c, o1 + e, r));
                self.m.quad(lid, f.at(u0 - e, o0 - e, z + hi - 0.1), f.at(u0 - e, o1 + e, z + hi - 0.1), f.at(c, o1 + e, r), f.at(c, o0 - e, r));
            }
            _ => {
                self.skin(&f, wall, u0, u1, o0, o1, z, z + hi, "flrk");
                self.skin(&f, "Coping", u0 - 0.12, u1 + 0.12, o0 - 0.12, o1 + 0.12, z + hi, z + hi + 0.14, if near { "flrku" } else { "flrk" });
                self.lid(&f, lid, u0 - 0.12, u1 + 0.12, o0 - 0.12, o1 + 0.12, z + hi + 0.14)
            }
        }
        // the door: in the back of a wedge, to the sunny end in the others
        let g = if kind == 0 { f.back(u1, o0) } else { f.out(u0, o1) };
        let c = c - u0;
        if self.m.mid() { self.skin(&g, DOOR[h.l.door], c - 0.45, c + 0.45, 0.0, 0.05, z + 0.1, z + 2.05, if near { "flrt" } else { "f" }) }
    }
    /// a glass roof light with four slopes
    fn light(&mut self, f: &Fr, u: f64, o: f64, w: f64, l: f64, z: f64) {
        let (a, b, c, d, k) = (u - w / 2.0, u + w / 2.0, o - l / 2.0, o + l / 2.0, z + 0.32);
        self.skin(f, "Zinc", a, b, c, d, z, k, "flrk");
        let (r, e) = (k + w * 0.36, (w * 0.42).min(l * 0.4));
        let p = [f.at(a, d, k), f.at(b, d, k), f.at(b, c, k), f.at(a, c, k)];
        let (q0, q1) = (f.at(u, d - e, r), f.at(u, c + e, r));
        if self.m.l == 2 { let m = "Dark"; self.m.poly(m, &[p[0], p[1], q0]); self.m.quad(m, p[1], p[2], q1, q0); self.m.poly(m, &[p[2], p[3], q1]); self.m.quad(m, p[3], p[0], q0, q1); return }
        self.pane("Glass", [p[1], p[2], q1, q0]); self.pane("Glass", [p[3], p[0], q0, q1]);
        self.pane("Glass", [p[0], p[1], q0, q0]); self.pane("Glass", [p[2], p[3], q1, q1]);
        self.beam("Zinc", q0, q1, 0.12, 0.07);
        if !self.m.near() { return }
        for (x, y) in [(p[0], q0), (p[1], q0), (p[2], q1), (p[3], q1)] { self.beam("Zinc", x, y, 0.07, 0.05) }
        for i in 1..3 { let t = i as f64 / 3.0; let r = lerp(q0, q1, t); self.beam("Zinc", lerp(p[1], p[2], t), r, 0.05, 0.04); self.beam("Zinc", lerp(p[0], p[3], t), r, 0.05, 0.04) }
    }
    /// four posts and open beams, green on top
    fn pergola(&mut self, f: &Fr, u0: f64, u1: f64, o0: f64, o1: f64, z: f64, t: &mut Dice) {
        let t = &mut t.own();
        let h = z + 2.25;
        if self.m.l == 2 { self.lid(f, "Wood", u0, u1, o0, o1, h); return self.lid(f, "BedF", u0 + 0.4, u1 - 0.9, o0 + 0.2, o1 - 0.2, h + 0.3) }
        for u in [u0 + 0.1, u1 - 0.1] { for o in [o0 + 0.1, o1 - 0.1] { self.skin(f, "Wood", u - 0.06, u + 0.06, o - 0.06, o + 0.06, z, h, "flrk") } }
        for o in [o0 + 0.1, o1 - 0.1] { self.skin(f, "Wood", u0 - 0.15, u1 + 0.15, o - 0.05, o + 0.05, h, h + 0.16, if self.m.near() { "fktu" } else { "ftk" }) }
        let n = rnd((u1 - u0) / 0.5).max(2);
        for i in 0..=n { let u = u0 + (u1 - u0) * i as f64 / n as f64; self.skin(f, "Wood", u - 0.06, u + 0.06, o0 - 0.15, o1 + 0.15, h + 0.16, h + 0.28, if self.m.near() { "lrtu" } else { "t" }) }
        for i in 0..3 { let c = f.at(u0 + (u1 - u0) * (0.25 + 0.2 * i as f64), o0 + (o1 - o0) * t.u(0.3, 0.7), h + 0.12); self.blob(t.of(&["Leaf", "Green", "Bloom"]), c, t.u(0.55, 0.85), 0.4, t.f()) }
    }
    /// The flat roof between o0 and o1: brick stacks on the party walls, a hut over the stairs, a roof light, and whatever
    /// its owner made of the sunny end.
    fn roof(&mut self, h: &H, o0: f64, o1: f64) {
        let (f, z, w, l) = (h.f, h.zr, h.w, o1 - o0);
        let mut t = h.l.die(6);
        let kind = h.l.roof;
        self.lid(&f, ["RoofS", "RoofG", "Tar", "RoofS", "RoofG"][kind], 0.0, w, o0, o1, z);
        for (a, b, c) in [(0.0, 0.24, "rt"), (w - 0.24, w, "lt")] { self.skin(&f, "Coping", a, b, o0, o1, z, z + PP, c) }
        if l < 2.6 { return }
        // the hut stands over the hall, along the party wall
        let hall = h.l.flip;
        let (hu0, hu1) = if hall { (w - 1.95, w - 0.24) } else { (0.24, 1.95) };
        let has_hut = l > 7.0;
        let hl = 2.9;
        let ho = o1 - (l * (0.36 + 0.13 * t.f())).max(1.2);
        if has_hut { self.hut(h, hu0, hu1, ho, hl, z, t.f() < 0.6) }
        // stacks: the wall without the hut has two, the other one or none
        let free = if hall { 0.0 } else { w };
        let tall = PP + t.u(0.9, 1.5);
        self.stack(h, free, o1 - l * 0.24, t.u(1.0, 1.7).min(l * 0.3), z, tall, &mut t);
        if l > 6.0 { self.stack(h, free, o1 - l * 0.74, t.u(0.9, 1.5), z, tall - 0.1, &mut t) }
        if l > 9.0 && t.f() < 0.6 { self.stack(h, w - free, o1 - l * 0.2, t.u(0.8, 1.2), z, tall, &mut t) }
        // the roof light over the stairwell
        let (a, b) = if hall { (0.7, w - 2.2) } else { (2.2, w - 0.7) };
        let mid = (a + b) / 2.0;
        if has_hut { let q: V2 = t.of(&[[1.25, 1.35], [1.15, 3.1], [1.6, 1.9]]); self.light(&f, mid + (b - a) * (t.f() - 0.5) * 0.2, ho - hl * 0.6 - l * 0.05 * t.f(), q[0].min(b - a - 0.5), q[1].min(l * 0.3), z) } else if l > 4.0 { self.light(&f, if hall { 1.9 } else { w - 1.9 }, o1 - l * 0.55, 1.3, 1.7, z) }
        // the sunny end
        let (p1, p0) = (o1 - 0.45, if has_hut { ho + 0.5 } else { o1 - l * 0.4 });
        if p1 - p0 < 1.9 { return self.vents(&f, w * 0.5, o0 + l * 0.12, z, &mut t) }
        let (u0, u1) = (0.75, w - 0.75);
        // (nearly a third of the narrow houses keep a plain roof: a street needs some calm)
        match if h.alone() && h.l.die(15).f() < 0.28 { 0 } else { kind } {
            0 => { self.vents(&f, w * 0.35, p0 + 0.9, z, &mut t); if l > 11.0 { self.light(&f, w * 0.62, (p0 + p1) / 2.0, 1.1, 1.5, z) } }
            1 | 3 => {
                // a timber deck with a rail, planters along its front
                let (d0, d1) = if kind == 1 { ((w * 0.5 - 1.7).max(u0), (w * 0.5 + 1.7).min(u1)) } else { (u0, u1) };
                self.skin(&f, "RoofW", d0, d1, p0, p1, z, z + 0.2, if self.m.near() { "flrkt" } else { "frt" });
                if self.m.near() { let n = rnd((d1 - d0) / 0.9); for i in 1..n { let u = d0 + (d1 - d0) * i as f64 / n as f64; self.lid(&f, "Trunk", u - 0.015, u + 0.015, p0, p1, z + 0.208) } }
                self.trough(&f, "Wood", d0 + 0.1, d1 - 0.1, p1 - 0.6, p1 - 0.1, z + 0.2, 0.42, &mut t);
                if kind == 3 { self.trough(&f, "Wood", d0 + 0.1, d0 + 0.55, p0 + 0.2, p1 - 0.75, z + 0.2, 0.42, &mut t) }
                if self.m.mid() { self.rails(&f, &[[d1 - 0.05, p1 - 0.1], [d1 - 0.05, p0 + 0.05], [d0 + 0.05, p0 + 0.05]], z + 0.2, 1.0, 0.22) }
                let arbour = kind == 3 && t.f() < 0.45 && p1 - p0 > 3.2;
                if arbour { self.pergola(&f, d1 - 2.9, d1 - 0.4, p0 + 0.3, (p0 + 2.7).min(p1 - 0.8), z + 0.2, &mut t) }
                let shade = t.f() < 0.4 && !arbour;
                self.table(&f, (d0 + d1) / 2.0 - if arbour { 0.7 } else { -0.2 }, (p0 + p1) / 2.0 - 0.2, z + 0.2, shade, &mut t)
            }
            2 => {
                self.lid(&f, "RoofT", 0.4, w - 0.4, p0, p1, z + 0.05);
                self.trough(&f, "Pot", 0.5, w - 0.5, p1 - 0.55, p1 - 0.05, z + 0.05, 0.45, &mut t);
                self.trough(&f, "Pot", w - 1.0, w - 0.55, p0 + 0.3, p1 - 0.75, z + 0.05, 0.45, &mut t);
                let arbour = p1 - p0 > 3.4 && t.f() < 0.55;
                if arbour { self.pergola(&f, 0.9, 3.5, p0 + 0.3, p0 + 2.6, z + 0.05, &mut t) }
                let shade = t.f() < 0.5 && !arbour;
                self.table(&f, w * if arbour { 0.66 } else { 0.52 }, (p0 + p1) / 2.0, z + 0.05, shade, &mut t)
            }
            _ => {
                // a meadow with a path through it
                self.skin(&f, "RoofL", 0.55, w - 0.55, p0, p1, z, z + 0.12, "ft");
                self.lid(&f, "Path", w * 0.5 - 0.4, w * 0.5 + 0.4, p0, p1, z + 0.15);
                for i in 0..self.m.pick(5, 3, 0) { let u = if i % 2 == 0 { t.u(1.2, (w * 0.5 - 1.2).max(1.25)) } else { t.u((w * 0.5 + 1.2).min(w - 1.25), w - 1.2) }; let o = p0 + 0.4 + (p1 - p0 - 0.8) * (i as f64 + 0.5) / self.m.pick(5.0, 3.0, 1.0); self.blob(t.of(&["Green", "Leaf", "Bloom", "Green2"]), f.at(u, o, z + 0.1), t.u(0.45, 0.8), t.u(0.5, 0.95), t.f()) }
                self.lid(&f, "RoofL", if hall { 0.6 } else { 1.2 }, if hall { w - 1.2 } else { w - 0.6 }, o0 + 0.5, o0 + (l * 0.14).max(0.9), z + 0.08);
            }
        }
        if has_hut && l > 9.0 { self.vents(&f, w * t.u(0.4, 0.6), o0 + l * 0.12, z, &mut t) }
    }
    /// pipes, a hatch and a cooler
    fn vents(&mut self, f: &Fr, u: f64, o: f64, z: f64, t: &mut Dice) {
        let t = &mut t.own();
        if self.m.l == 2 { return }
        let k = t.f();
        self.skin(f, "Zinc", u - 0.4, u + 0.4, o - 0.45, o + 0.45, z, z + if k < 0.5 { 0.75 } else { 0.35 }, "flrkt");
        if self.m.near() {
            if k < 0.5 { let c = f.p(u, o); let p: Vec<V3> = ngon(c[0], c[1], 0.3, 8, 0.0).iter().map(|p| at(*p, z + 0.77)).collect(); self.m.poly("Dark", &p) }
            for (x, y) in [(1.0, 0.3), (-0.95, -0.2)] { let c = f.p(u + x, o + y); self.lathe("Zinc", c, &[[0.07, z], [0.07, z + 0.6], [0.0, z + 0.62]], 5, 0.0) }
        }
    }
    /// The walk-up's roof: tar, a hut, a water tank or a pigeon loft, chairs and washing.
    fn roof3(&mut self, h: &H, court: Option<[f64; 3]>) {
        let (f, z, w) = (h.f, h.zr, h.w);
        let (o0, o1) = (-h.dep, -0.36);
        let l = o1 - o0;
        let mut t = h.l.die(7);
        let base = ["RoofS", "RoofG", "Tar", "RoofS", "Tar"][h.l.roof];
        let top = z + PP;
        if let Some([c0, c1, c]) = court {
            for (a, b, u0, u1) in [(c0, o1, 0.0, w), (c1, c0, c, w - c), (o0, c1, 0.0, w)] { self.lid(&f, base, u0, u1, a, b, z) }
            for (a, b) in [(c0, o1), (o0, c1)] { for (u, v, k) in [(0.0, 0.24, "rt"), (w - 0.24, w, "lt")] { self.skin(&f, "Coping", u, v, a, b, z, top, k) } }
            if self.m.mid() { for (u, v, k) in [(c - 0.02, c + 0.2, "rt"), (w - c - 0.2, w - c + 0.02, "lt")] { self.skin(&f, "Coping", u, v, c1, c0, z, top - 0.08, k) }
            for (u, v) in [(0.0, c + 0.2), (w - c - 0.2, w)] { self.skin(&f, "Coping", u, v, c0 - 0.02, c0 + 0.2, z, top, "ft"); self.skin(&f, "Coping", u, v, c1 - 0.2, c1 + 0.02, z, top, "kt") } }
        } else {
            self.lid(&f, base, 0.0, w, o0, o1, z);
            for (u, v, k) in [(0.0, 0.24, "rt"), (w - 0.24, w, "lt")] { self.skin(&f, "Coping", u, v, o0, o1, z, top, k) }
        }
        if l < 3.0 { return }
        let up = PP + t.u(0.8, 1.3);
        self.stack(h, 0.0, o1 - l * 0.17, t.u(0.9, 1.5).min(l * 0.25), z, up, &mut t);
        self.stack(h, w, o1 - l * 0.82, t.u(0.9, 1.5).min(l * 0.25), z, up, &mut t);
        if l < 6.0 { return self.light(&f, w * 0.45, o1 - l * 0.55, 1.3, 1.6, z) }
        let m = w / 2.0;
        let ho = o1 - l * 0.40;
        self.hut(h, m - 0.95, m + 0.95, ho, 3.0, z, t.f() < 0.7);
        if l > 11.0 { self.light(&f, m, o1 - l * 0.655, 1.4, 1.5, z) }
        // the front: boards, chairs and a parasol, or washing
        let front = l * 0.40 - 0.7;
        let what = match t.n(6) { k if k > 3 && !h.alone() => k - 4, k => k };
        if front > 2.4 {
            let (p0, p1) = (ho + 0.4, o1 - 0.5);
            if what > 3 { self.vents(&f, m + if h.l.flip { 1.2 } else { -1.2 }, p1 - front * 0.3, z, &mut t) }
            else if what != 1 { let (a, b) = (m - 1.7, (m + 1.9).min(w - 0.8)); self.lid(&f, if what == 2 { "RoofT" } else { "RoofW" }, a, b, p0, p1, z + 0.06); self.trough(&f, "Wood", a + 0.1, b - 0.1, p1 - 0.5, p1 - 0.05, z + 0.06, 0.4, &mut t); self.chairs(&f, m, (p0 + p1) / 2.0 - 0.2, z + 0.06, &mut t); if what == 3 { self.table(&f, m + 0.9, p0 + 0.9, z + 0.06, true, &mut t) } }
            else { self.washing(&f, 0.8, w - 0.8, p0 + 0.3, p1 - 0.5, z, &mut t) }
        }
        // the back: a tank on legs, a pigeon loft, or washing
        let (q0, q1) = (o0 + 0.5, o1 - l * 0.76);
        if q1 - q0 < 1.8 { return }
        let c = (q0 + q1) / 2.0;
        match if h.n >= 5 { t.n(5) } else { 2 + t.n(3) } {
            0 | 1 => self.tank(f.p(m - 0.5, c), z, (q1 - q0).min(2.7) / 2.0, &mut t),
            2 => self.loft(&f, m - 1.3, m + 0.9, c - 0.8, c + 0.8, z),
            3 if what != 1 => self.washing(&f, 0.9, w - 0.9, q0, q1, z, &mut t),
            _ => self.vents(&f, m, c, z, &mut t),
        }
    }
    fn chairs(&mut self, f: &Fr, u: f64, o: f64, z: f64, t: &mut Dice) {
        let t = &mut t.own();
        if !self.m.near() { return }
        for i in 0..3 {
            let c = u - 1.1 + i as f64 * 0.95;
            let mat = t.of(&["Cloth", "Cloth2", "AwnB", "AwnA"]);
            let (a, b) = (o - 0.7, o + 0.7);
            // (a long seat and a leaning back)
            self.skin(f, mat, c - 0.28, c + 0.28, a + 0.45, b, z + 0.28, z + 0.33, "flrktu");
            let q = [f.at(c - 0.28, a + 0.45, z + 0.31), f.at(c + 0.28, a + 0.45, z + 0.31), f.at(c + 0.28, a, z + 0.85), f.at(c - 0.28, a, z + 0.85)];
            self.m.quad(mat, q[0], q[1], q[2], q[3]); self.m.quad(mat, q[3], q[2], q[1], q[0])
        }
    }
    /// two posts, three lines, sheets on them
    fn washing(&mut self, f: &Fr, u0: f64, u1: f64, o0: f64, o1: f64, z: f64, t: &mut Dice) {
        let t = &mut t.own();
        if self.m.l == 2 { return }
        let (h, n) = (z + 2.0, 2);
        for u in [u0, u1] { self.skin(f, "Wood", u - 0.06, u + 0.06, (o0 + o1) / 2.0 - 0.06, (o0 + o1) / 2.0 + 0.06, z, h + 0.1, "flrkt"); if self.m.near() { self.skin(f, "Wood", u - 0.05, u + 0.05, o0, o1, h, h + 0.09, "flrktu") } }
        for i in 0..n {
            let o = o0 + 0.1 + (o1 - o0 - 0.2) * i as f64 / (n - 1) as f64;
            if self.m.near() { self.skin(f, "Coping", u0, u1, o - 0.01, o + 0.01, h + 0.02, h + 0.04, "fkt") }
            let mut u = u0 + 0.25;
            while u < u1 - 0.9 { let k = t.u(0.5, 1.3).min(u1 - 0.15 - u); let mat = t.of(&["Cloth", "Cloth", "Cloth2", "AwnC", "AwnB"]); let d = t.u(0.7, 1.35); self.skin(f, mat, u, u + k, o, o, h - d, h + 0.02, "fk"); u += k + t.u(0.08, 0.5) }
        }
    }
    fn tank(&mut self, c: V2, z: f64, r: f64, t: &mut Dice) {
        let t = &mut t.own();
        let (n, h, up) = (self.m.pick(10, 7, 5), r * 1.9, t.u(2.0, 2.8));
        let zb = z + up;
        if self.m.mid() { for i in 0..4 { let a = PI / 4.0 + PI / 2.0 * i as f64; let p = [c[0] + a.cos() * r * 0.86, c[1] + a.sin() * r * 0.86]; self.m.bx("Iron", p[0] - 0.1, p[1] - 0.1, z, p[0] + 0.1, p[1] + 0.1, zb, "bt") } } else { self.m.bx("Iron", c[0] - r * 0.36, c[1] - r * 0.36, z, c[0] + r * 0.36, c[1] + r * 0.36, zb, "bt") }
        let mut p = ngon(c[0], c[1], r, n, 0.0);
        self.lathe("Tank", c, &[[r, zb], [r * 0.94, zb + h]], n, 0.0);
        self.lathe("Lead", c, &[[r * 1.06, zb + h - 0.03], [0.0, zb + h + r * 0.62]], n, 0.0);
        if self.m.near() { for k in [0.12, 0.5, 0.88] { let rr = r * (1.0 - 0.06 * k) + 0.02; self.lathe("Iron", c, &[[rr, zb + h * k], [rr, zb + h * k + 0.06]], n, 0.0) } }
        if self.m.mid() { p.reverse(); let p: Vec<V3> = p.iter().map(|q| at(*q, zb)).collect(); self.m.poly("Iron", &p); self.m.bx("Wood", c[0] - r, c[1] - 0.12, zb - 0.2, c[0] + r, c[1] + 0.12, zb - 0.01, "") }
    }
    /// a pigeon loft: a boarded shed with a wire front
    fn loft(&mut self, f: &Fr, u0: f64, u1: f64, o0: f64, o1: f64, z: f64) {
        let (a, b) = (z + 2.15, z + 1.75);
        let p = [[-o1, z + 0.35], [-o0, z + 0.35], [-o0, b], [-o1, a]];
        self.exo(&f.right(u1, 0.0), "Fence", "Fence", &p, u0 - u1, 0.0, true);
        let e = 0.15;
        let q = [f.at(u0 - e, o1 + e, a + 0.09), f.at(u1 + e, o1 + e, a + 0.09), f.at(u1 + e, o0 - e, b), f.at(u0 - e, o0 - e, b)];
        self.m.quad("Lead", q[0], q[1], q[2], q[3]);
        if self.m.l == 2 { return }
        self.q(f, "Dark", u0 + 0.15, u1 - 0.75, o1 + 0.02, z + 0.8, z + 1.8);
        for u in [u0 + 0.1, u1 - 0.1] { self.skin(f, "Wood", u - 0.08, u + 0.08, o0, o1, z, z + 0.36, "flrk") }
        if self.m.near() { let n = 6; for i in 0..=n { let u = u0 + 0.15 + (u1 - u0 - 0.9) * i as f64 / n as f64; self.skin(f, "Cloth", u - 0.02, u + 0.02, o1, o1 + 0.05, z + 0.8, z + 1.8, "flr") } self.skin(f, "Wood", u0 + 0.05, u1 - 0.65, o1, o1 + 0.3, z + 0.7, z + 0.76, "flrtu") }
    }
    // ---------------------------------------------------------------- street levels
    /// Paving and iron fence of a front area; `gap`: the way in.
    fn fence(&mut self, h: &H, gap: V2) {
        let (f, o, z) = (h.f, h.s - 0.1, PAV);
        if h.s < 0.8 || self.m.l == 2 { return }
        let last = !matches!(h.east, Side::House(..));
        let end = h.w - 0.07;
        for (a, b) in [(0.07, gap[0]), (gap[1], end)] {
            if b - a < 0.3 { continue }
            self.skin(&f, "Curb", a, b, o - 0.09, o + 0.09, z, z + 0.2, if self.m.near() { "fkt" } else { "ft" });
            // (further off the plants behind it show through its colour)
            if self.m.near() { self.rails(&f, &[[a, o], [b, o]], z + 0.2, 0.95, 0.17) } else { self.skin(&f, "VeilB", a, b, o, o, z + 0.2, z + 1.15, "fk") }
        }
        let mut ends = vec![0.07];
        if last { ends.push(end) }
        for u in ends { self.rails(&f, &[[u, o], [u, 0.05]], z, 1.1, 0.24) }
        if self.m.near() { for u in [0.07, gap[0], gap[1], end] { self.skin(&f, "Iron", u - 0.05, u + 0.05, o - 0.05, o + 0.05, z, z + 1.35, "flrkt") } }
    }
    /// The way up to the door: straight steps between stone or iron sides, on a shallow lot along the front.
    fn stoop(&mut self, h: &H, u: f64) {
        let (f, zp, s) = (h.f, h.lv[0], h.s);
        let mut t = h.l.die(8);
        let trim = h.trim();
        let n = rnd((zp - 0.0) / 0.17).max(1);
        let half = 0.78;
        let e = if zp > 1.2 { 0.3 } else { 0.22 };
        let side = zp > 1.2 && s < 2.9; // along the front
        if side {
            let wide = (s - 0.12).min(1.15);
            let dir = if u < h.w / 2.0 { 1.0 } else { -1.0 };
            let step = ((h.w - 2.4) / (n as f64)).min(0.27);
            let (a, b) = (u - dir * 0.72, u + dir * 0.72);
            // the landing, then steps down towards the middle of the front
            self.skin(&f, trim, a.min(b), a.max(b), 0.0, wide, 0.0, zp, "flrt");
            let run = step * (n - 1) as f64;
            if self.m.near() { for i in 1..n { let (x, y) = (b + dir * step * (i - 1) as f64, b + dir * step * i as f64); let z = zp * (n - i) as f64 / n as f64; self.skin(&f, "Step", x.min(y), x.max(y), 0.0, wide, z - 0.17, z, if dir > 0.0 { "rt" } else { "lt" }); self.skin(&f, trim, x.min(y), x.max(y), 0.0, wide, 0.0, z, "f") } }
            else {
                let c = b + dir * run;
                let q = [f.at(b, wide, zp), f.at(c, wide, 0.1), f.at(c, 0.0, 0.1), f.at(b, 0.0, zp)];
                if dir > 0.0 { self.m.quad("Step", q[0], q[1], q[2], q[3]); self.m.poly(trim, &[f.at(b, wide, 0.0), f.at(c, wide, 0.0), q[0]]) } else { self.m.quad("Step", q[1], q[0], q[3], q[2]); self.m.poly(trim, &[f.at(c, wide, 0.0), f.at(b, wide, 0.0), q[0]]) }
            }
            if self.m.mid() {
                let gap = if self.m.near() { 0.17 } else { 0.0 };
                let o = wide - 0.06;
                self.rail(f.at(a, o, zp), f.at(b, o, zp), 0.95, gap);
                self.rail(f.at(a, 0.04, zp), f.at(a, o, zp), 0.95, gap);
                self.rail(f.at(b, o, zp), f.at(b + dir * run, o, zp / n as f64), 0.95, gap);
            }
            return;
        }
        // straight: a landing, then the steps to just inside the lot line
        let land = if zp > 1.2 { 0.72 } else { (s - 0.1 - 0.27 * (n - 1) as f64).clamp(0.3, 0.7) };
        let end = if zp > 1.2 { s - 0.06 } else { (land + 0.29 * (n.max(2) - 1) as f64).min(s - 0.02) };
        let step = (end - land) / (n.max(2) - 1) as f64;
        let (a, b) = (u - half, u + half);
        if self.m.l == 2 {
            // (steps and sides as one wedge)
            return self.exu(&f, "Step", &[[0.0, 0.0], [end, 0.0], [end, 0.35], [land, zp + 0.25], [0.0, zp + 0.25]], a - e, b + e)
        }
        if self.m.near() {
            self.lid(&f, "Step", a, b, -0.1, land, zp);
            for i in 0..n { let (o, z) = (land + step * i as f64, zp * (n - i) as f64 / n as f64); self.q(&f, "Riser", a, b, o, z - zp / n as f64, z); if i + 1 < n { self.lid(&f, "Step", a, b, o, o + step + 0.03, z - zp / n as f64) } }
        } else {
            self.lid(&f, "Step", a, b, -0.1, land, zp);
            self.m.quad("Step", f.at(a, end, 0.1), f.at(b, end, 0.1), f.at(b, land, zp), f.at(a, land, zp))
        }
        let iron = !h.l.stone || zp < 1.2;
        let hi = if iron { 0.1 } else { 0.62 };
        for (x, y) in [(a - e, a), (b, b + e)] {
            let sect = [[0.0, 0.0], [end, 0.0], [end, zp / n as f64 + hi], [land, zp + hi], [0.0, zp + hi]];
            self.exu(&f, trim, &sect, x, y);
            if self.m.l == 2 { continue }
            let c = (x + y) / 2.0;
            let (p0, p1, p2) = (f.at(c, 0.05, zp + hi), f.at(c, land, zp + hi), f.at(c, end - 0.1, zp / n as f64 + hi + 0.08));
            if iron {
                let gap = if self.m.near() { 0.17 } else { 0.0 };
                self.rail(p0, p1, 0.86, gap); self.rail(p1, p2, 0.86, gap);
                if zp > 1.2 { self.skin(&f, if self.m.near() { "Iron" } else { trim }, c - 0.09, c + 0.09, end - 0.2, end - 0.02, PAV, zp / n as f64 + 1.35, if self.m.near() { "flrkt" } else { "frt" }) }
                if self.m.near() && zp > 1.2 { self.lathe("Iron", f.p(c, end - 0.11), &[[0.05, zp / n as f64 + 1.35], [0.12, zp / n as f64 + 1.46], [0.0, zp / n as f64 + 1.6]], 6, 0.0) }
            } else {
                // a stone coping, a heavy post at the foot with a ball or an urn
                if self.m.near() { self.beam(trim, p0, p1, e + 0.12, 0.1); self.beam(trim, p1, p2, e + 0.12, 0.1) }
                let zq = zp / n as f64 + hi + 0.45;
                self.skin(&f, trim, x - 0.05, y + 0.05, end - 0.36, end + 0.04, 0.0, zq, if self.m.near() { "flrkt" } else { "flrt" });
                if self.m.near() { self.skin(&f, trim, x - 0.11, y + 0.11, end - 0.42, end + 0.06, zq - 0.14, zq, "flrktu"); let q = f.p(c, end - 0.16); if t.f() < 0.5 { self.lathe(trim, q, &[[0.08, zq], [0.18, zq + 0.12], [0.18, zq + 0.24], [0.0, zq + 0.36]], 6, 0.0) } else { self.blob("Green", at(q, zq), 0.3, 0.5, 0.2) } }
            }
        }
        // an iron hood on chains over a low door (a step of one floor has its parapet there)
        if h.sh == 3 && !(h.under && h.n < 3) {
            let z = zp + 2.75 + 0.5;
            let p = (s - 0.05).clamp(0.9, 1.35);
            self.skin(&f, "Iron", u - 1.05, u + 1.05, 0.0, p, z, z + 0.16, "flrtu");
            if self.m.mid() { self.m.quad("Lead", f.at(u - 1.05, p, z + 0.17), f.at(u + 1.05, p, z + 0.17), f.at(u + 1.05, 0.0, z + 0.42), f.at(u - 1.05, 0.0, z + 0.42)); }
            if self.m.near() { for k in [-0.95, 0.95] { self.beam("Iron", f.at(u + k, 0.02, z + 0.95), f.at(u + k, p - 0.1, z + 0.12), 0.04, 0.04); self.lantern(&f, u + k * 1.12, 0.0, zp + 2.0) } }
        }
        // the front area on both sides: paving, a bed along the fence
        self.fence(h, [a - e - 0.02, b + e + 0.02]);
        if s > 1.2 { for (x, y) in [(0.2, a - e - 0.15), (b + e + 0.15, h.w - 0.2)] { if y - x > 0.9 { let k = (s * 0.24).clamp(0.4, 0.75); self.bed(&f, x, y, s - 0.25 - k, s - 0.25, PAV, 0.75, &mut t) } } }
        if zp > 1.2 && self.m.near() { let x = if u < h.w / 2.0 { b + e + 0.5 } else { a - e - 0.5 }; for i in 0..2 { let c = f.at(x + (if u < h.w / 2.0 { 1.0 } else { -1.0 }) * (0.1 + i as f64 * 2.2), 0.42, PAV); self.pot(c, &mut t) } }
    }
    fn pot(&mut self, c: V3, t: &mut Dice) { let t = &mut t.own(); self.lathe("Pot", [c[0], c[1]], &[[0.16, c[2]], [0.23, c[2] + 0.4], [0.0, c[2] + 0.38]], 6, 0.0); self.blob(t.of(&["Green", "Leaf", "Bloom"]), add(c, [0.0, 0.0, 0.35]), 0.33, t.u(0.4, 0.8), 0.3) }
    /// a lamp on the wall
    fn lantern(&mut self, f: &Fr, u: f64, o: f64, z: f64) {
        if !self.m.near() { return }
        self.skin(f, "Iron", u - 0.03, u + 0.03, o, o + 0.2, z + 0.42, z + 0.46, "flrtu");
        self.skin(f, "Glow", u - 0.08, u + 0.08, o + 0.08, o + 0.24, z, z + 0.32, "flrku");
        self.skin(f, "Iron", u - 0.11, u + 0.11, o + 0.05, o + 0.27, z + 0.32, z + 0.42, "flrktu")
    }
    /// The garden front: a porch of iron and glass, a bay window, a paved garden behind a hedge.
    fn yard(&mut self, h: &H, u: f64, bay: bool) {
        let (f, s, zp, w) = (h.f, h.s, h.lv[0], h.w);
        let mut t = h.l.die(9);
        let left = u < w / 2.0;
        // the step, the porch
        if self.m.mid() { self.skin(&f, "Step", u - 0.95, u + 0.95, -0.1, 0.75f64.min(s - 0.2), 0.0, zp, "flrt") }
        let (z, p, hw) = (zp + 3.05, (s - 0.3).clamp(0.6, 1.5), 1.05);
        let q = [f.at(u - hw, p, z), f.at(u + hw, p, z), f.at(u + hw, 0.02, z + 0.5), f.at(u - hw, 0.02, z + 0.5)];
        if self.m.l == 2 { self.m.quad("WinR", q[0], q[1], q[2], q[3]) } else {
            self.pane("Glass", q); self.pane("Glass", [q[3], q[2], q[1], q[0]]);
            self.skin(&f, "Iron", u - hw - 0.03, u + hw + 0.03, p - 0.04, p + 0.04, z - 0.14, z + 0.04, if self.m.near() { "flrktu" } else { "ft" });
        }
        if self.m.near() {
            for i in 0..4 { let k = u - hw + 2.0 * hw * i as f64 / 3.0; self.beam("Iron", f.at(k, p, z), f.at(k, 0.02, z + 0.5), 0.05, 0.06) }
            for k in [-hw + 0.04, hw - 0.04] { self.skin(&f, "Iron", u + k - 0.04, u + k + 0.04, p - 0.06, p + 0.02, PAV, z - 0.1, "flrk"); self.beam("Iron", f.at(u + k, 0.02, z - 0.55), f.at(u + k, p - 0.4, z - 0.05), 0.04, 0.05) }
        }
        self.lantern(&f, u + if left { 1.05 } else { -1.05 }, 0.0, zp + 1.9);
        // a bay window beside it
        if bay {
            let (a, b) = if left { (u + 1.25, w - 0.35) } else { (0.35, u - 1.25) };
            if b - a > 1.6 {
                let c = (a + b) / 2.0;
                let k = ((b - a) / 2.0).min(2.0);
                let top = h.lv[1] - 0.3;
                let ring = self.bay(h, &f, c - k, c + k, (s - 0.5).clamp(0.4, 0.8), false, 0.0, top, &[[zp + 0.6, top - zp - 1.0]], false);
                self.cap(h, &ring, top)
            }
        }
        if s < 1.3 { return self.bedrow(h, u) }
        // the path, the hedge, the tree in its paving, the bench
        if self.m.mid() { self.lid(&f, "Path", 0.12, w - 0.12, 0.05, s - 0.62, PAV + 0.02) }
        let (g0, g1) = (u - 0.75, u + 0.75);
        for (a, b) in [(0.12, g0), (g1, w - 0.12)] {
            if b - a < 0.5 { continue }
            self.hedge(&f, a, b, s - 0.6, s - 0.12)
        }
        if self.m.near() { for k in [g0 - 0.02, g1 + 0.02] { self.skin(&f, h.trim(), k - 0.17, k + 0.17, s - 0.5, s - 0.16, 0.0, 1.15, "flrkt"); self.skin(&f, "Glow", k - 0.09, k + 0.09, s - 0.42, s - 0.24, 1.2, 1.48, "flrk"); self.skin(&f, "Iron", k - 0.14, k + 0.14, s - 0.47, s - 0.19, 1.48, 1.58, "flrktu"); } }
        let tu = if left { w - 1.35 } else { 1.35 };
        if (tu - u).abs() > 1.9 && s > 2.2 {
            self.tree(f.p(tu, s - 1.35), t.u(3.4, 4.6), 1.0, &mut t);
            if self.m.near() { self.skin(&f, "Soil", tu - 0.4, tu + 0.4, s - 1.75, s - 0.95, PAV, PAV + 0.06, "flrkt") }
        }
        if w > 5.6 && s > 2.2 && self.m.near() {
            // the bench, its back to the hedge
            let c = if left { u + 2.15 } else { u - 2.15 };
            let o = s - 0.95;
            self.skin(&f, "Wood", c - 0.6, c + 0.6, o - 0.45, o, PAV + 0.4, PAV + 0.46, "flrktu");
            self.skin(&f, "Wood", c - 0.6, c + 0.6, o + 0.02, o + 0.06, PAV + 0.55, PAV + 0.95, "flrkt");
            for k in [-0.5, 0.5] { self.skin(&f, "Iron", c + k - 0.03, c + k + 0.03, o - 0.42, o + 0.04, PAV, PAV + 0.4, "flrk") }
        }
    }
    /// a clipped hedge, its shoulders rounded where someone stands beside it
    fn hedge(&mut self, f: &Fr, a: f64, b: f64, o0: f64, o1: f64) {
        let (z, h) = (PAV, PAV + 0.74);
        if !self.m.near() { return self.skin(f, "Hedge", a, b, o0, o1, z, h, "flrkt") }
        self.exu(f, "Hedge", &[[o0 + 0.04, z], [o1 - 0.04, z], [o1, z + 0.18], [o1, h - 0.16], [o1 - 0.12, h], [o0 + 0.12, h], [o0, h - 0.16], [o0, z + 0.18]], a, b)
    }
    /// all the garden there is room for before a shallow house
    fn bedrow(&mut self, h: &H, u: f64) {
        for (a, b) in [(0.15, u - 1.0), (u + 1.0, h.w - 0.15)] { if b - a > 0.5 { self.hedge(&h.f, a, b, h.s - 0.42, h.s - 0.08) } }
    }
    /// A shop in front of the house, out to the pavement: timber posts, big panes, a blank board, an awning, the house
    /// door beside it; its flat roof is a terrace.
    fn shop(&mut self, h: &H) {
        let (f, w) = (h.f, h.w);
        let o = h.s - 0.2;
        let g = f.out(0.0, o);
        let top = h.lv[1] - 0.12;
        let mut t = h.l.die(10);
        let wood = ["DoorA", "DoorC", "DoorB", "DoorE", "DoorD"][h.l.door];
        let hall = if w < 5.4 { 1.55 } else { 1.85 };
        let left = h.db() == 0;
        let (d0, d1, a, b) = if left { (0.0, hall, hall, w) } else { (w - hall, w, 0.0, w - hall) };
        // the house door in the house's own stone
        let ud = (d0 + d1) / 2.0;
        self.wall(h, &g, h.wall(), d0, d1, 0.0, top, &[Op { u: ud, z: 0.17, w: 1.05, h: 2.7, arch: 0, head: 1, kind: K::Door }]);
        self.info.doors.insert(0, g.p(ud, 0.0));
        // both ends of the shop, its roof
        if o > 0.05 {
            for (q, side) in [(f.left(0.0, 0.0), h.west), (f.right(w, o), h.east)] { if !matches!(side, Side::House(..)) { self.q(&q, h.side(), 0.0, o, 0.0, 0.0, top + 0.02) } }
            self.lid(&f, "Lead", 0.0, w, 0.0, o + 0.05, top);
        }
        // the shop front: a board, panes over a low panel, its own door
        let zb = [PAV, 0.62, 2.62, 3.05, 3.72];
        let c = (a + b) / 2.0;
        let shut = if b - a > 3.6 { if t.f() < 0.5 { [a + 0.32, a + 1.42] } else { [b - 1.42, b - 0.32] } } else if left { [b - 1.25, b - 0.25] } else { [a + 0.25, a + 1.25] };
        if self.m.l == 2 {
            self.q(&g, wood, a, b, 0.0, 0.0, top);
            self.q(&g, "WinR", a + 0.3, b - 0.3, 0.06, 0.6, 3.0)
        } else {
            self.q(&g, wood, a, b, 0.0, zb[3], top);
            let (x0, x1) = (a + 0.26, b - 0.26);
            for (x, y) in [(a, x0), (x1, b)] { self.skin(&g, wood, x, y, -0.3, 0.08, 0.0, zb[3] + 0.0, "flr") }
            // panes on both sides of the door
            let r = -0.12;
            for (x, y) in [(x0, shut[0]), (shut[1], x1)] {
                if y - x < 0.25 { self.q(&g, wood, x, y, r, 0.0, zb[3]); continue }
                self.skin(&g, wood, x, y, r, 0.03, 0.0, zb[1], "flrt");
                self.gl(&g, "Shop", x, y, r, zb[1], zb[3]);
                self.q(&g, wood, x, y, r + 0.05, zb[2] - 0.05, zb[2] + 0.05);
                if self.m.near() {
                    let n = rnd((y - x) / 1.3).max(1);
                    for i in 0..=n { let u = x + (y - x) * i as f64 / n as f64; self.skin(&g, wood, u - 0.04, u + 0.04, r, r + 0.09, zb[1], zb[3], "flr") }
                    let half = h.l.die(12).f() < 0.45;
                    if half { self.q(&g, "Cloth", x + 0.05, y - 0.05, r + 0.02, zb[1], zb[1] + 0.75); self.skin(&g, "Brass", x + 0.05, y - 0.05, r, r + 0.04, zb[1] + 0.75, zb[1] + 0.79, "ftu") }
                    else {
                        let mut t = h.l.die(13);
                        let k = rnd((y - x) / 0.42).max(1);
                        for i in 0..k { let c = x + (y - x) * (i as f64 + 0.5) / k as f64; let (w, z) = (t.u(0.1, 0.16), t.u(0.18, 0.62)); self.skin(&g, t.of(&["Cloth", "AwnC", "Pot", "Cloth2", "Brass", "AwnB"]), c - w, c + w, r, r + 0.07, zb[1], zb[1] + z, "flrt") }
                    }
                    let k = rnd((y - x) / 0.33).max(1);
                    for i in 1..k { let u = x + (y - x) * i as f64 / k as f64; self.q(&g, wood, u - 0.015, u + 0.015, r + 0.04, zb[2] + 0.05, zb[3]) }
                    for i in 0..n { let (p, q) = (x + (y - x) * i as f64 / n as f64, x + (y - x) * (i + 1) as f64 / n as f64); self.m.fine = true; self.skin(&g, h.trim(), p + 0.14, q - 0.14, 0.03, 0.05, 0.2, zb[1] - 0.12, "flrt"); self.m.fine = false }
                }
            }
            // its door, a little further in
            let (x, y, r) = (shut[0], shut[1], -0.5);
            self.gl(&g, "Shop", x, y, r, 0.1, zb[3]);
            self.lid(&g, "Step", x, y, r, 0.0, 0.1);
            self.skin(&g, wood, x, x, r, 0.0, 0.1, zb[3], "r"); self.skin(&g, wood, y, y, r, 0.0, 0.1, zb[3], "l");
            for (p, q, z0, z1) in [(x, x + 0.12, 0.1, 2.3), (y - 0.12, y, 0.1, 2.3), (x, y, 0.1, 0.5), (x, y, 2.2, 2.35)] { self.q(&g, wood, p, q, r + 0.05, z0, z1) }
            if self.m.near() { self.skin(&g, "Brass", y - 0.2, y - 0.16, r + 0.05, r + 0.11, 1.0, 1.4, "flrk"); self.m.quad(wood, g.at(a, -0.5, zb[3]), g.at(b, -0.5, zb[3]), g.at(b, 0.0, zb[3]), g.at(a, 0.0, zb[3])) }
            self.info.doors.push(g.p((x + y) / 2.0, 0.0))
        }
        // the board over it, blank, and a moulding along the whole front
        let bw = (b - a - 0.7).min(4.6);
        self.skin(&g, "Sign", c - bw / 2.0, c + bw / 2.0, 0.0, 0.1, zb[3] + 0.14, zb[4] - 0.06, if self.m.near() { "flrtu" } else { "f" });
        if self.m.l == 2 { self.info.doors.push(g.p((shut[0] + shut[1]) / 2.0, 0.0)) }
        let k = g.p(c, 0.1);
        self.info.boards.push(Board { x: k[0], y: k[1], z: (zb[3] + zb[4] + 0.08) / 2.0, face: -PI / 2.0, w: bw, h: zb[4] - zb[3] - 0.2 });
        let line = [g.p(0.0, 0.0), g.p(w, 0.0)];
        let sect: &[V2] = &[[0.0, zb[4]], [0.1, zb[4]], [0.3, zb[4] + 0.18], [0.34, top + 0.06], [-0.2, top + 0.1], [-0.2, top]];
        self.run(h.trim(), &line, sect, true);
        // the awning
        let cloth = AWN[h.l.awn];
        let (y0, y1, p) = (zb[3] + 0.06, zb[2] - 0.08, 1.05);
        let q = [g.at(a + 0.2, p, y1), g.at(b - 0.2, p, y1), g.at(b - 0.2, 0.09, y0), g.at(a + 0.2, 0.09, y0)];
        let striped = t.f() < 0.55;
        let stripes = if self.m.near() && striped { rnd((b - a - 0.4) / 0.45) | 1 } else { 1 };
        let cloth = if striped && !self.m.near() { AWNM[h.l.awn] } else { cloth };
        for i in 0..stripes {
            let (x, y) = (i as f64 / stripes as f64, (i + 1) as f64 / stripes as f64);
            let mat = if i % 2 == 0 { cloth } else { "Cloth" };
            let e = [lerp(q[0], q[1], x), lerp(q[0], q[1], y), lerp(q[3], q[2], y), lerp(q[3], q[2], x)];
            self.m.quad(mat, e[0], e[1], e[2], e[3]);
            let dn = |v: V3| [v[0], v[1], v[2] - 0.24];
            if self.m.mid() { self.m.quad(mat, dn(e[0]), dn(e[1]), e[1], e[0]) }
            if self.m.near() { self.m.quad(mat, e[3], e[2], e[1], e[0]); self.m.quad(mat, dn(e[1]), dn(e[0]), e[0], e[1]) }
        }
        if self.m.near() { for (x, y, n) in [(q[0], q[3], 0), (q[1], q[2], 1)] { let low = [y[0], y[1], x[2]]; if n == 0 { self.m.poly(cloth, &[low, x, y]); self.m.poly(cloth, &[x, low, y]) } else { self.m.poly(cloth, &[x, low, y]); self.m.poly(cloth, &[low, x, y]) } } }
        self.lantern(&g, if left { d1 - 0.17 } else { d0 + 0.17 }, 0.0, 2.0);
        // the terrace over it
        if o > 1.6 {
            self.lid(&f, ["RoofT", "RoofW", "Path"][t.n(3)], 0.3, w - 0.3, 0.12, o - 0.25, top + 0.04);
            if self.m.mid() { self.rails(&f, &[[0.12, 0.05], [0.12, o + 0.02], [w - 0.12, o + 0.02], [w - 0.12, 0.05]], top + 0.08, 0.9, 0.2) }
            self.trough(&f, "Pot", 0.5, w - 0.5, o - 0.72, o - 0.3, top + 0.04, 0.4, &mut t)
        }
        if self.m.near() { let c = if left { d0 + 0.3 } else { d1 - 0.3 }; if h.s > 0.8 { self.pot(g.at(c, 0.3, PAV), &mut t) } }
    }
}
