//! STREAMLINE BLOCK: a working block of the thirties, after the great round-cornered loft building on West 26th Street
//! (New York, 1931). Ribbons of black steel sash run unbroken round the corners, between bands of brick and the pale
//! edges of the concrete floors; a cast stone base below, a deep crown above.
//! SHAPE 1 straight block, a tank house on its roof; 2 set-back top; 3 a stair tower over the entrance. It and the bays of a long
//! front stand out of the wall, and the wall's own bands of brick, pale edge and glass run on across them.
//! GROUND 1 lobby, 2 shops, 3 loading bays (a garage, where the house is low).
//! Paint: Wall = brick; Band = the pale floor edges, base and crown; Steel = sash, canopies; Plinth = polished foot.
//! WallR and BandR are the same colours, shaded round on the corners. Names in F are the flat averages of the far level.
use crate::mesh::*;
use crate::{Board, Info, Lot};
use std::f64::consts::PI;

/// floor to floor, and the line of the second floor
const FL: f64 = 3.7;
const G1: f64 = 4.9;
/// the ribbon: how deep it lies, its sill over the floor line, its head under the next one
const REC: f64 = 0.24;
const SILL: f64 = 1.12;
const HEAD: f64 = 0.28;
/// the pale edge of a floor: how tall it is, how far it stands out
const EDGE: f64 = 0.42;
const E: f64 = 0.07;
/// at street level: head of the openings, top of the pale band over them
const HG: f64 = 3.3;
const BG: f64 = 4.25;
/// how far the stair tower stands out of the front (just more than the crown), and the brick bay of a long front
const OUT: f64 = 0.88;
const BAY: f64 = 0.4;
type M4 = &'static str;
type P4 = [f64; 4];
type Seg = (P4, P4, f64);
const UP: V3 = [0.0, 0.0, 1.0];

/// the line of floor f (0 the street)
fn zf(f: i64) -> f64 { if f < 1 { 0.0 } else { G1 + (f - 1) as f64 * FL } }
fn cnt(x: f64) -> i64 { round_even(x) as i64 }
fn hyp(a: V2, b: V2) -> f64 { (b[0] - a[0]).hypot(b[1] - a[1]) }
fn up3(o: V2) -> V3 { [o[0], o[1], 0.0] }
fn seg(p: P4, q: P4) -> Seg { (p, q, (q[0] - p[0]).hypot(q[1] - p[1])) }
fn round(m: M4) -> M4 { match m { "Wall" => "WallR", "Band" => "BandR", "Edge" => "EdgeR", m => m } }

/// A straight frame on a wall: u along it, o out of it, z up.
#[derive(Clone, Copy, Debug)]
struct Wall { a: V2, d: V2, o: V2, l: f64 }
impl Wall {
    fn new(a: V2, d: V2, l: f64) -> Wall { Wall { a, d, o: [d[1], -d[0]], l } }
    fn p(&self, u: f64, o: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o, z] }
    fn q(&self, u: f64, o: f64) -> V2 { let p = self.p(u, o, 0.0); [p[0], p[1]] }
    fn out(&self, o: f64) -> Wall { Wall { a: self.q(0.0, o), ..*self } }
}
/// A block with round corners; every point of its outline knows its outward normal. Corners 0 south west, 1 south east,
/// 2 north east, 3 north west; side i runs from corner i to the next: 0 south, 1 east, 2 north, 3 west.
/// `cut`: the part of the south side that the stair tower hides.
struct Ring { b: [f64; 4], r: f64, k: usize, v: Vec<P4>, cut: V2 }
impl Ring {
    fn new(b: [f64; 4], r: f64, k: usize) -> Ring {
        let c = [[b[0] + r, b[1] + r], [b[2] - r, b[1] + r], [b[2] - r, b[3] - r], [b[0] + r, b[3] - r]];
        let v = (0..4).flat_map(|i| (0..=k).map(move |j| { let t = PI + PI / 2.0 * (i as f64 + j as f64 / k as f64); [c[i][0] + r * t.cos(), c[i][1] + r * t.sin(), t.cos(), t.sin()] })).collect();
        Ring { b, r, k, v, cut: [0.0; 2] }
    }
    fn segs(&self) -> Vec<Seg> {
        let n = self.v.len();
        let mut o: Vec<Seg> = (0..n).map(|i| seg(self.v[i], self.v[(i + 1) % n])).collect();
        if self.cut[1] > 0.0 { // the south side in two pieces
            let (p, q, l) = o[self.k];
            let at = |u: f64| [p[0] + (q[0] - p[0]) * u / l, p[1], p[2], p[3]];
            o[self.k] = seg(p, at(self.cut[0]));
            o.push(seg(at(self.cut[1]), q));
        }
        o
    }
    /// is the point u of side i in front of the tower?
    fn free(&self, i: usize, u: f64) -> bool { i > 0 || u <= self.cut[0] || u >= self.cut[1] }
    fn corner(&self, i: usize) -> Vec<Seg> { let a = i * (self.k + 1); (a..a + self.k).map(|j| seg(self.v[j], self.v[j + 1])).collect() }
    fn side(&self, i: usize) -> Wall {
        let (p, q) = (self.v[i * (self.k + 1) + self.k], self.v[(i + 1) % 4 * (self.k + 1)]);
        let l = (q[0] - p[0]).hypot(q[1] - p[1]);
        Wall::new([p[0], p[1]], [-p[3], p[2]], l)
    }
    /// a frame standing on corner i, t (0 to 1) of the way round it
    fn on(&self, i: usize, t: f64) -> Wall {
        let a = PI + PI / 2.0 * (i as f64 + t);
        let j = i * (self.k + 1) + (t * self.k as f64).round() as usize;
        Wall::new([self.v[j][0], self.v[j][1]], [-a.sin(), a.cos()], 0.0)
    }
    fn poly(&self, off: f64) -> Vec<V2> { self.v.iter().map(|v| [v[0] + v[2] * off, v[1] + v[3] * off]).collect() }
    fn size(&self) -> V2 { [self.b[2] - self.b[0], self.b[3] - self.b[1]] }
    fn area(&self) -> f64 { let s = self.size(); s[0] * s[1] - (4.0 - PI) * self.r * self.r }
}
/// What stands between two piers at street level.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Cell { Entry, Shop(usize), Window, High, Gate(bool), Staff, Blank }
/// A stretch of a side that keeps its own form: the stair tower, a brick bay of a long front, or the entrance alone.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind { Tower, Bay, Portal }
type Mark = (f64, f64, Kind);

struct G<'a> {
    m: &'a mut Mesh, lot: Lot, n: i64, info: Info,
    /// metres between the strong bars of a ribbon
    unit: f64,
    /// a very big house: fewer small things
    lean: bool,
    /// top of the glass, for the city's glass shader
    top: f64,
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    m.soft.extend(["WallR", "BandR", "EdgeR", "WoodR"].map(String::from));
    let n = lot.floors.max(1) as i64;
    let vol = lot.w * lot.d * n as f64;
    let mut g = G { m, lot, n, info: Info { pave: 0.05, eaves: zf(n), foot: crate::Foot { floors: 1, z: zf(1), each: FL }, ..Info::default() }, unit: if vol < 24000.0 { 1.25 } else { 1.7 }, lean: vol > 24000.0, top: zf(n) };
    g.block();
    g.info
}

impl G<'_> {
    // ------------------------------------------------ flat pieces on a wall
    #[allow(clippy::too_many_arguments)]
    fn face(&mut self, w: &Wall, m: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        self.m.quad_uv(m, w.p(u0, o, z0), w.p(u1, o, z0), w.p(u1, o, z1), w.p(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [0.0; 2])
    }
    fn glass(&mut self, w: &Wall, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        self.m.quad_uv("Glass", w.p(u0, o, z0), w.p(u1, o, z0), w.p(u1, o, z1), w.p(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [w.l.max(u1 - u0), self.top])
    }
    /// a box on a wall from depth o0 out to o1; `f`: which faces besides the front: t top, e ends, u underside, b back
    #[allow(clippy::too_many_arguments)]
    fn slab(&mut self, w: &Wall, m: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, f: &str) {
        let far = self.m.l > 0; // seen from above and from afar: no underside, no back, nothing thin
        if far { let mut q = [u1 - u0, o1 - o0, z1 - z0]; q.sort_by(|a, b| a.partial_cmp(b).unwrap()); if q[1] < THIN[self.m.l as usize] { return } }
        self.face(w, m, u0, u1, o1, z0, z1);
        let p = |u, o, z| w.p(u, o, z);
        if f.contains('t') { self.m.quad(m, p(u0, o1, z1), p(u1, o1, z1), p(u1, o0, z1), p(u0, o0, z1)) }
        if f.contains('e') { self.side(w, m, u1, o0, o1, z0, z1, true); self.side(w, m, u0, o0, o1, z0, z1, false) }
        if f.contains('u') && !far { self.m.quad(m, p(u0, o0, z0), p(u1, o0, z0), p(u1, o1, z0), p(u0, o1, z0)) }
        if f.contains('b') { self.m.quad(m, p(u1, o0, z0), p(u0, o0, z0), p(u0, o0, z1), p(u1, o0, z1)) }
    }
    /// an upright face square to a wall at u; `right`: it looks along the wall, else back
    #[allow(clippy::too_many_arguments)]
    fn side(&mut self, w: &Wall, m: &str, u: f64, o0: f64, o1: f64, z0: f64, z1: f64, right: bool) {
        let (a, b) = if right { (o1, o0) } else { (o0, o1) };
        self.m.quad_uv(m, w.p(u, a, z0), w.p(u, b, z0), w.p(u, b, z1), w.p(u, a, z1), [[a, z0], [b, z0], [b, z1], [a, z1]], [0.0; 2])
    }
    /// sweep a profile [(out, z)] round a ring. Going up = a wall, going out = a soffit, coming back in = a top.
    fn belt(&mut self, s: &[Seg], mats: &[M4], prof: &[V2]) {
        let mut u = 0.0;
        for (p, q, l) in s {
            for i in 0..prof.len() - 1 {
                let (a, b) = (prof[i], prof[i + 1]);
                let f = |v: &P4, e: V2| [v[0] + v[2] * e[0], v[1] + v[3] * e[0], e[1]];
                let m = mats[i.min(mats.len() - 1)];
                let m = if p[2] != q[2] && (b[1] - a[1]) > (b[0] - a[0]).abs() { round(m) } else { m };
                self.m.quad_uv(m, f(p, a), f(q, a), f(q, b), f(p, b), [[u, a[1]], [u + l, a[1]], [u + l, b[1]], [u, b[1]]], [0.0; 2]);
            }
            u += l;
        }
    }
    fn gbelt(&mut self, s: &[Seg], off: f64, z0: f64, z1: f64) {
        let (mut u, len) = (0.0, s.iter().map(|g| g.2).sum());
        for (p, q, l) in s {
            let f = |v: &P4, z: f64| [v[0] + v[2] * off, v[1] + v[3] * off, z];
            self.m.quad_uv("Glass", f(p, z0), f(q, z0), f(q, z1), f(p, z1), [[u, z0], [u + l, z0], [u + l, z1], [u, z1]], [len, self.top]);
            u += l;
        }
    }
    fn flat(&mut self, m: &str, p: &[V2], z: f64) { let p: Vec<V3> = p.iter().map(|q| at(*q, z)).collect(); self.m.poly(m, &p) }
    /// a turned piece: profile [(radius, height)] round an upright axis
    #[allow(clippy::too_many_arguments)]
    fn lathe(&mut self, mats: &[M4], c: V2, z: f64, prof: &[V2], n: usize, cap: bool) {
        let ring = |r: f64| ngon(c[0], c[1], r, n, 0.5);
        for i in 0..prof.len() - 1 { let (a, b) = (prof[i], prof[i + 1]); self.m.loft(mats[i.min(mats.len() - 1)], &ring(a[0]), &ring(b[0]), z + a[1], z + b[1]) }
        if cap { let e = prof[prof.len() - 1]; self.flat(mats[mats.len() - 1], &ring(e[0]), z + e[1]) }
    }
    // ------------------------------------------------ the wall: a ribbon of sash, a band of brick
    /// a strong upright bar: two slanted faces, which catch the light as a rolled section does
    fn bar(&mut self, w: &Wall, u: f64, o: f64, a: f64, b: f64) {
        let h = 0.06;
        if self.m.l > 0 || self.lean { self.face(w, "Steel", u - h, u + h, o + 0.06, a, b); return }
        self.m.quad("Steel", w.p(u - h, o, a), w.p(u, o + 0.14, a), w.p(u, o + 0.14, b), w.p(u - h, o, b));
        self.m.quad("Steel", w.p(u, o + 0.14, a), w.p(u + h, o, a), w.p(u + h, o, b), w.p(u, o + 0.14, b));
    }
    /// The ribbon from sill a to head b: glass from end to end, a strong bar every unit, thin ones between them that only
    /// show close up.
    fn ribbon(&mut self, rg: &Ring, a: f64, b: f64) {
        let s = rg.segs();
        self.gbelt(&s, -REC, a, b);
        if self.m.l == 2 { return }
        let (o, two) = (-REC, if self.m.near() { 2 } else { 1 });
        for i in 0..4 {
            let w = rg.side(i);
            let n = cnt(w.l / self.unit).max(1);
            for j in 0..=n { let u = w.l * j as f64 / n as f64; if rg.free(i, u) { self.bar(&w, u, o, a, b) } }
            for j in 1..rg.k / two { let w = rg.on(i, (j * two) as f64 / rg.k as f64); self.bar(&w, 0.0, o, a, b) }
            if !self.m.near() { continue }
            let k = if self.lean { 0 } else { 2 };
            self.m.fine = true;
            for j in 0..n { for q in 1..k { let u = w.l * (j as f64 + q as f64 / k as f64) / n as f64; if rg.free(i, u) { self.face(&w, "Steel", u - 0.025, u + 0.025, o + 0.03, a, b) } } }
            if k > 0 { for j in (1..rg.k).step_by(2) { let w = rg.on(i, j as f64 / rg.k as f64); self.face(&w, "Steel", -0.025, 0.025, o + 0.03, a, b) } }
            self.m.fine = false;
        }
        if self.m.near() {
            let z = a + (b - a) * 0.68;
            self.belt(&s, &["Steel"], &[[o + 0.05, z - 0.045], [o + 0.05, z + 0.045]]);
            self.m.fine = true;
            let z = a + (b - a) * 0.34;
            self.belt(&s, &["Steel"], &[[o + 0.03, z - 0.025], [o + 0.03, z + 0.025]]);
            self.m.fine = false;
        }
    }
    /// From the window head at z0 to the next sill at z1: the pale edge of the floor, brick, a thin sill.
    fn band(&mut self, s: &[Seg], z0: f64, z1: f64) {
        let t = z0 + EDGE;
        match self.m.l {
            0 if z0 < 13.0 => self.belt(s, &["Edge", "Edge", "Edge", "Wall", "Edge"], &[[-REC, z0], [E, z0], [E, t], [0.0, t + 0.02], [0.0, z1 - 0.1], [0.05, z1 - 0.1], [0.05, z1], [-REC, z1 + 0.03]]),
            0 => self.belt(s, &["Edge", "Edge", "Edge", "Wall", "Edge"], &[[-REC, z0], [E, z0], [E, t], [0.0, t + 0.02], [0.0, z1], [-REC, z1 + 0.03]]),
            1 => self.belt(s, &["Edge", "Edge", "Wall", "Edge"], &[[E, z0], [E, t], [0.0, t + 0.02], [0.0, z1], [-REC, z1 + 0.03]]),
            _ => self.belt(s, &["Edge", "Wall", "Edge"], &[[E, z0], [E, t], [0.0, z1], [-REC, z1 + 0.05]]),
        }
    }
    /// The floors f0 to f1 of one ring: every band over the window below it, every ribbon. The first band is the base's.
    fn storeys(&mut self, rg: &Ring, f0: i64, f1: i64) {
        let s = rg.segs();
        self.info.area += rg.area() * (f1 - f0) as f64;
        for f in f0.max(1)..f1 {
            if f > f0.max(1) { self.band(&s, zf(f) - HEAD, zf(f) + SILL) }
            self.ribbon(rg, zf(f) + SILL, zf(f + 1) - HEAD);
        }
    }
    /// Over the top windows: a pale ledge like the brim of a hat, a deep pale frieze, brick with three thin lines, a coping.
    fn crown(&mut self, rg: &Ring, z0: f64, zr: f64) {
        let s = rg.segs();
        let (a, b, c) = (z0 + 0.26, z0 + 1.2, zr + 1.62);
        let end = [[0.1, c - 0.24], [0.1, c], [-0.34, c], [-0.34, zr]];
        let cope: [M4; 3] = ["Band", "Band", "Flash"];
        let head = [[-REC, z0], [0.74, z0 + 0.02], [0.8, z0 + 0.18], [0.14, a], [0.14, b], [0.02, b + 0.06]];
        if self.m.l == 2 { self.belt(&s, &["Band", "Band", "Band", "Wall", "Band", "Band", "Flash"], &[[0.8, z0], [0.8, z0 + 0.2], [0.14, a], [0.1, b], [0.05, c - 0.24], [0.1, c], [-0.34, c], [-0.34, zr]]); return }
        self.belt(&s, &["Band"], &head[if self.m.near() { 0 } else { 1 }..]);
        self.belt(&s, &["Wall"], &[head[5], [0.0, c - 0.24]]);
        self.belt(&s, &cope, &end);
        if !self.m.near() { return }
        for i in 0..3 { let z = b + 0.2 + i as f64 * 0.17; self.belt(&s, &["Band"], &[[0.025, z], [0.025, z + 0.06]]) }
        // the frieze is reeded: shallow upright ribs
        for i in 0..4 {
            let w = rg.side(i);
            let n = cnt(w.l / if self.lean { 1.7 } else { 0.85 }).max(1);
            for j in 0..=n { let u = w.l * j as f64 / n as f64; if rg.free(i, u) { self.slab(&w, "Band", u - 0.09, u + 0.09, 0.14, 0.2, a - 0.02, b - 0.1, "e") } }
            for j in 1..rg.k { let w = rg.on(i, j as f64 / rg.k as f64); self.slab(&w, "Band", -0.09, 0.09, 0.12, 0.2, a - 0.02, b - 0.1, "e") }
        }
    }
    /// The plain edge of a setback: the floor's pale edge, brick, a coping.
    fn parapet(&mut self, rg: &Ring, z0: f64, zr: f64) {
        let (s, t, c) = (rg.segs(), z0 + EDGE, zr + 1.0);
        let p = [[-REC, z0], [E, z0], [E, t], [0.0, t + 0.02], [0.0, c - 0.2], [0.08, c - 0.2], [0.08, c], [-0.32, c], [-0.32, zr]];
        self.belt(&s, &["Band", "Band", "Band", "Wall", "Band", "Band", "Band", "Flash"][if self.m.near() { 0 } else { 1 }..], &p[if self.m.near() { 0 } else { 1 }..]);
    }
    // ------------------------------------------------ the whole block
    fn block(&mut self) {
        let (w, d, n, shape) = (self.lot.w, self.lot.d, self.n, self.lot.shape);
        self.m.prism("Pave", &rect(-w / 2.0, -d / 2.0, w / 2.0, d / 2.0), 0.0, 0.05, Some("Pave"), None);
        let b = [-w / 2.0 + 0.4, -d / 2.0 + 0.45, w / 2.0 - 0.45, d / 2.0 - 0.4];
        let mn = (b[2] - b[0]).min(b[3] - b[1]);
        let r = cl(mn * 0.17, 1.7, 5.2).min(mn * 0.3);
        // the floors of each tier: all in one, or the top ones drawn in once or twice
        let up = if shape != 2 { 0 } else { match n { 1 => 0, 2..=5 => 1, 6..=8 => 2, 9..=12 => 3, _ => 4 + (n - 13) / 4 } };
        let tiers: Vec<i64> = match up { 0 => vec![n], 1 | 2 => vec![n - up, up], _ => vec![n - up, up - up / 3, up / 3] };
        let step = cl(mn * 0.1, 1.2, 3.4).min((mn - 5.5) / 2.0 / (tiers.len() - 1).max(1) as f64);
        let mut rings: Vec<Ring> = (0..tiers.len()).map(|i| {
            let s = step * i as f64;
            let r = (r - s * 0.4).max(1.5).min((mn - 2.0 * s) * 0.3);
            Ring::new([b[0] + s, b[1] + s, b[2] - s, b[3] - s], r, self.steps(r))
        }).collect();
        let hall = shape == 2 && n == 1; // a single storey has a raised hall for its set-back top
        let marks: Vec<Vec<Mark>> = (0..4).map(|i| self.marks(i, rings[0].side(i).l)).collect();
        if let Some(t) = marks[0].iter().find(|m| m.2 == Kind::Tower) { rings[0].cut = [t.0 + 0.1, t.1 - 0.1] }
        self.base(&rings[0], &marks);
        let mut f = 0;
        for (i, rg) in rings.iter().enumerate() {
            let (g, last) = (f + tiers[i], i + 1 == rings.len());
            if f > 0 { self.belt(&rg.segs(), &["Band", "Wall", "Band"], &[[E, zf(f)], [E, zf(f) + 0.3], [0.0, zf(f) + SILL], [-REC, zf(f) + SILL + 0.03]]) }
            self.storeys(rg, f, g);
            let (z0, zr) = (if g == 1 { BG } else { zf(g) - HEAD }, zf(g));
            if last && !hall { self.crown(rg, z0, zr) } else { self.parapet(rg, z0, zr) }
            self.flat(if last { "Roof" } else { "Tile" }, &rg.poly(-0.3), zr);
            f = g;
        }
        for (i, m) in marks.iter().enumerate() { let w = rings[0].side(i); for k in m { self.mark(&w, *k, tiers[0], tiers.len() == 1) } }
        if hall {
            let (s, z) = (cl(mn * 0.17, 1.6, 6.0), zf(1));
            let q = Ring::new([b[0] + s, b[1] + s, b[2] - s, b[3] - s], r.min((mn - 2.0 * s) * 0.3), self.steps(r));
            self.belt(&q.segs(), &["Wall", "Band"], &[[0.0, z], [0.0, z + 1.25], [-REC, z + 1.28]]);
            self.ribbon(&q, z + 1.25, z + 2.35);
            self.crown(&q, z + 2.35, z + 2.65);
            self.flat("Roof", &q.poly(-0.3), z + 2.65);
            return self.roof(&q, z + 2.65, None);
        }
        self.roof(&rings[rings.len() - 1], zf(n), marks[0].iter().find(|m| m.2 == Kind::Tower).copied());
    }
    /// steps round a corner of radius r: two to every sash unit close by
    fn steps(&self, r: f64) -> usize {
        let k = 2 * cnt(r * PI / 2.0 / 1.25).max(3) as usize;
        match self.m.l { 0 if self.lean => (k * 3 / 5 / 2 * 2).max(6), 0 => k, 1 => (k / 2).max(4), _ => 2 }
    }
    /// What breaks the even run of a side: the entrance on the south front, the stair tower round it, and on long fronts
    /// a brick bay in the middle, or three.
    fn marks(&self, side: usize, l: f64) -> Vec<Mark> {
        let c = l / 2.0;
        let mut o = vec![];
        let bays: &[f64] = if l > 95.0 { &[1.0 / 6.0, 0.5, 5.0 / 6.0] } else if l > 52.0 { &[0.5] } else { &[] };
        for t in bays { o.push((l * t - 2.7, l * t + 2.7, Kind::Bay)) }
        if side == 0 {
            o.retain(|q| (q.0 + q.1 - l).abs() > 0.1);
            if self.lot.shape == 3 { let h = cl(l * 0.15, 1.9, 4.2); o.push((c - h, c + h, Kind::Tower)) }
            else if !bays.is_empty() { o.push((c - 2.7, c + 2.7, Kind::Bay)) }
            else if l < 7.0 { o.push((0.0, 2.5_f64.min(l * 0.5), Kind::Portal)) }
            else { let h = cl(l * 0.09, 1.45, 2.1); o.push((c - h, c + h, Kind::Portal)) }
        }
        o.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
        o
    }
    // ------------------------------------------------ the street level
    /// The cells of a side between its marks, piers between them: shops, windows and bays for lorries where the street
    /// is, plain walls with high windows at the back.
    fn cells(&self, side: usize, l: f64, marks: &[Mark]) -> Vec<(f64, f64, Cell)> {
        let mut o: Vec<(f64, f64, Cell)> = vec![];
        let run = |o: &mut Vec<(f64, f64, Cell)>, a: f64, b: f64| {
            if b - a < 1.2 { if b - a > 0.05 { o.push((a, b, Cell::Blank)) } return }
            let n = cnt((b - a) / 5.2).max(1);
            for j in 0..n { o.push((a + (b - a) * j as f64 / n as f64, a + (b - a) * (j + 1) as f64 / n as f64, Cell::Window)) }
        };
        let mut u = 0.0;
        for m in marks { run(&mut o, u, m.0); o.push((m.0, m.1, if side == 0 && (m.2 != Kind::Bay || (m.0 + m.1 - l).abs() < 0.1) { Cell::Entry } else { Cell::Staff })); u = m.1 }
        run(&mut o, u, l);
        let n = o.iter().filter(|c| c.2 == Cell::Window).count();
        let mut j = 0;
        for c in o.iter_mut().filter(|c| c.2 == Cell::Window) {
            let (last, front) = (j + 1 == n && n > 2, j < (n * 3).div_ceil(5));
            c.2 = match (side, self.lot.ground) {
                (0, 1) => Cell::Window,
                (0, 2) => Cell::Shop(j),
                (0, _) => if n > 2 && last { Cell::Window } else { Cell::Gate(j % 3 == 1) },
                (1, 1) => if last { Cell::Gate(false) } else { Cell::Window },
                (1, 2) => if front { Cell::Shop(j + 3) } else if last { Cell::Gate(false) } else { Cell::High },
                (1, _) => if j == 0 && n > 1 { Cell::Window } else if front { Cell::Gate(j % 3 == 2) } else { Cell::High },
                (2, _) => if j == n / 2 { Cell::Staff } else { Cell::High },
                _ => if last { Cell::Gate(false) } else { Cell::High },
            };
            j += 1;
        }
        o
    }
    fn base(&mut self, rg: &Ring, marks: &[Vec<Mark>]) {
        let s = rg.segs();
        // the pale band over the openings, then brick up to the first sill
        let near = self.m.near();
        let mut p = vec![[-0.5, HG], [0.08, HG], [0.08, BG]];
        if self.n > 1 { p.truncate(2); p.extend([[0.08, BG - 0.2], [0.24, BG - 0.18], [0.24, BG - 0.04], [0.0, BG]]) }
        self.belt(&s, if self.n > 1 { &["Band"] } else if near { &["Band", "Wall"] } else { &["Wall"] }, &p[if near { 0 } else { 1 }..]);
        if self.n > 1 && !(self.lot.shape == 2 && self.n == 2) {
            let z = G1 + SILL;
            let p: &[V2] = &[[0.0, BG], [0.0, z - 0.1], [0.05, z - 0.1], [0.05, z], [-REC, z + 0.03]];
            if near { self.belt(&s, &["Wall", "Band", "Band", "Band"], p) } else { self.belt(&s, &["Wall", "Band"], &[p[0], [0.0, z], p[4]]) }
        }
        for (i, k) in marks.iter().enumerate() {
            let w = rg.side(i);
            let street = i < 2;
            if self.m.l == 2 {
                let m = if !street { "BackF" } else { ["LobbyF", "ShopF", "DockF"][self.lot.ground.clamp(1, 3) as usize - 1] };
                self.face(&w, m, 0.0, w.l, -0.12, 0.0, HG);
                self.belt(&rg.corner(i), &[if street { m } else { "BackF" }], &[[-0.12, 0.0], [-0.12, HG]]);
                continue
            }
            let cells = self.cells(i, w.l, k);
            for (j, c) in cells.iter().enumerate() {
                let (a, b) = (c.0 + if j == 0 { 0.45 } else { 0.36 }, c.1 - if j + 1 == cells.len() { 0.45 } else { 0.36 });
                self.pier(&w, if j == 0 { 0.0 } else { c.0 - 0.36 }, a);
                if j + 1 == cells.len() { self.pier(&w, b, w.l) }
                self.cell(&w, a, b, c.2);
            }
            self.turn(rg, i);
        }
    }
    fn pier(&mut self, w: &Wall, a: f64, b: f64) {
        self.slab(w, "Stone", a, b, -0.5, 0.0, 0.0, HG, "e");
        if self.m.near() { self.slab(w, "Plinth", a - 0.03, b + 0.03, -0.45, 0.05, 0.0, 0.62, "te") }
    }
    /// sash in an opening: upright bars, and a stronger one across under the top lights
    #[allow(clippy::too_many_arguments)]
    fn sash(&mut self, w: &Wall, a: f64, b: f64, o: f64, z0: f64, z1: f64, cross: f64) {
        self.glass(w, a, b, o, z0, z1);
        let n = cnt((b - a) / 1.15).max(1);
        for j in 1..n { self.bar(w, a + (b - a) * j as f64 / n as f64, o, z0, z1) }
        if self.m.near() { self.face(w, "Steel", a, b, o + 0.08, cross - 0.05, cross + 0.05); for (u, s) in [(a, 0.09), (b - 0.09, 0.09)] { self.face(w, "Steel", u, u + s, o + 0.07, z0, z1) } }
    }
    fn cell(&mut self, w: &Wall, a: f64, b: f64, c: Cell) {
        match c {
            Cell::Window => { self.slab(w, "Plinth", a, b, -0.35, -0.08, 0.0, 0.8, "t"); self.sash(w, a, b, -0.32, 0.8, HG, 2.55) }
            Cell::High => { self.slab(w, "Wall", a, b, -0.35, -0.08, 0.0, 1.95, ""); self.slab(w, "Band", a, b, -0.35, -0.04, 1.95, 2.05, "t"); self.sash(w, a, b, -0.32, 2.05, HG, 2.7) }
            Cell::Gate(open) => self.gate(w, a, b, open),
            Cell::Staff => {
                let c = (a + b) / 2.0;
                let h = 0.6_f64.min((b - a) / 2.0 - 0.1);
                self.slab(w, "Wall", a, c - h, -0.35, -0.08, 0.0, HG, "e"); self.slab(w, "Wall", c + h, b, -0.35, -0.08, 0.0, HG, "e");
                self.door(w, c, -0.32, 2.0 * h, 2.3, HG, 1, true);
                self.lamp(w, (c + h + 0.35).min(b - 0.15), 2.4, -0.08);
            }
            Cell::Blank => self.face(w, "Wall", a, b, -0.08, 0.0, HG),
            Cell::Shop(k) => self.shop(w, a, b, k),
            Cell::Entry => {} // drawn with its portal
        }
    }
    /// The street level round corner i: the ribbon comes down to a shop window or an office, at the back to high windows.
    fn turn(&mut self, rg: &Ring, i: usize) {
        let (s, back) = (rg.corner(i), i > 1);
        let (z, m) = if back { (2.05, "Wall") } else { (if self.lot.ground == 2 { 0.55 } else { 0.8 }, "Plinth") };
        self.belt(&s, &[m, "Band"], &[[-0.08, 0.0], [-0.08, z], [-0.32, z + 0.02]]);
        if self.lot.ground == 2 && !back { return self.show(rg, i, z) }
        self.gbelt(&s, -0.32, z, HG);
        let two = if self.m.near() { 2 } else { 1 };
        for j in 1..rg.k / two { let w = rg.on(i, (j * two) as f64 / rg.k as f64); self.bar(&w, 0.0, -0.32, z, HG) }
        if self.m.near() { let c = if back { 2.7 } else { 2.55 }; self.belt(&s, &["Steel"], &[[-0.24, c - 0.05], [-0.24, c + 0.05]]) }
    }
    /// a round shop window: no glass in the way of the goods, a lit wall behind them
    fn show(&mut self, rg: &Ring, i: usize, z: f64) {
        let (s, hz) = (rg.corner(i), 2.62);
        let deep = -(rg.r - 0.25).min(1.15);
        self.belt(&s, &["Trim"], &[[-0.32, z], [deep, z]]);
        self.belt(&s, &["Lit"], &[[deep, z], [deep, hz + 0.05]]);
        self.gbelt(&s, -0.14, hz, HG);
        if !self.m.near() { return }
        for (t, r) in [(0.0, true), (1.0, false)] { let w = rg.on(i, t); self.side(&w, "Lit", 0.0, deep, -0.14, z, hz + 0.05, r) }
        self.belt(&s, &["Glow"], &[[deep, hz + 0.02], [-0.14, hz + 0.02]]);
        self.belt(&s, &["Steel"], &[[-0.08, hz - 0.03], [-0.08, hz + 0.07]]);
        for j in (0..=rg.k).step_by(2) { let w = rg.on(i, j as f64 / rg.k as f64); self.slab(&w, "Steel", -0.03, 0.03, -0.2, -0.1, z, HG, "e") }
        for j in (1..rg.k).step_by(2) { let w = rg.on(i, j as f64 / rg.k as f64); self.goods(&w, 0.0, -0.6, z, 2, j / 2) }
    }
    /// A shop between two piers: lit windows with goods, their ends turning in to a set-back door; a board for its name.
    fn shop(&mut self, w: &Wall, a: f64, b: f64, k: usize) {
        let (f, bk, dp, hz, l) = (-0.14, -1.15, -1.4, 2.62, b - a);
        let (wd, r) = if l < 3.2 { (1.05, 0.2) } else { (1.3, 0.4) };
        let c = if l < 3.2 { if k % 2 == 1 { a + wd / 2.0 } else { b - wd / 2.0 } } else { (a + b) / 2.0 + if l > 6.0 { 0.0 } else { l * 0.11 * if k % 2 == 1 { 1.0 } else { -1.0 } } };
        self.info.doors.push(w.q(c, dp));
        self.sign(w, a, b, k);
        self.awning(w, a - 0.12, b + 0.12, HG + 0.02, 1.15, ["Awn", "Awn2"][k % 2]);
        if self.m.l == 1 { // sill, lit room, door, top lights
            self.slab(w, "Plinth", a, b, bk, f, 0.0, 0.55, "t");
            self.face(w, "Lit", a, b, bk, 0.55, hz + 0.1);
            self.glass(w, c - wd / 2.0, c + wd / 2.0, bk + 0.05, 0.55, HG);
            self.glass(w, a, b, f, hz, HG);
            return
        }
        for s in [-1.0, 1.0] {
            let (e, h) = (if s < 0.0 { a } else { b }, c + s * wd / 2.0); // pier side and door side
            let room = (h - e).abs() > r + 0.15;
            // the side of the way in
            let q = if room { bk } else { -0.1 };
            self.side(w, "Stone", h, dp, q, 0.05, HG, s < 0.0);
            self.side(w, "Lit", e, bk, -0.4, 0.05, HG, s < 0.0);
            if !room { continue }
            let mut p: Vec<V2> = vec![[e, f], [h + s * r, f], [h, f - r * 1.3], [h, bk]];
            if s > 0.0 { p.reverse() }
            for q in p.windows(2) {
                let (p0, p1) = (q[0], q[1]);
                let d = hyp(p0, p1);
                let n = [(p0[1] - p1[1]) / d, (p1[0] - p0[0]) / d];
                let x = |p: V2, o: f64, z: f64| w.p(p[0] + n[0] * o, p[1] + n[1] * o, z);
                for (m, z0, z1, o) in [("Plinth", 0.05, 0.5, 0.0), ("Steel", 0.5, 0.56, 0.04), ("Steel", hz, hz + 0.1, 0.03), ("Glass", hz + 0.1, HG, 0.0)] {
                    self.m.quad_uv(m, x(p0, o, z0), x(p1, o, z0), x(p1, o, z1), x(p0, o, z1), [[p0[0], z0], [p0[0] + d, z0], [p0[0] + d, z1], [p0[0], z1]], [w.l, self.top])
                }
                self.m.quad("Steel", x(p0, 0.04, 0.56), x(p1, 0.04, 0.56), x(p1, -0.04, 0.56), x(p0, -0.04, 0.56));
            }
            if s < 0.0 { p.push([a, bk]) } else { p.insert(0, [b, bk]) }
            let lay = |z: f64, up: bool| -> Vec<V3> { let mut o: Vec<V3> = p.iter().map(|q| w.p(q[0], q[1], z)).collect(); if !up { o.reverse() } o };
            let (floor, ceil) = (lay(0.54, true), lay(hz + 0.02, false));
            self.m.poly("Trim", &floor);
            self.m.poly("Glow", &ceil);
            let (x0, x1) = (e.min(h), e.max(h));
            self.face(w, "Lit", x0, x1, bk, 0.5, hz + 0.05);
            let run = (h + s * r - e).abs();
            let n = cnt(run / 1.7).max(1);
            for i in 0..=n { let u = e - s * run * i as f64 / n as f64; self.slab(w, "Steel", u - 0.025, u + 0.025, f - 0.05, f + 0.03, 0.56, hz, "e") }
            let n = ((run / 1.0) as usize).min(if self.lean { 1 } else { 3 });
            for i in 0..n { self.goods(w, e - s * run * (i as f64 + 0.5) / n as f64, -0.62, 0.54, k, i) }
        }
        self.door(w, c, dp, wd - 0.16, 2.35, HG, 1, false);
        self.slab(w, "Pave", c - wd / 2.0, c + wd / 2.0, dp, -0.02, 0.05, 0.1, "t");
    }
    /// a shop's blank name board on the pale band, dark in a steel frame: the game writes the name
    fn sign(&mut self, w: &Wall, a: f64, b: f64, k: usize) {
        let (z0, z1) = (HG + 0.14, BG - 0.24);
        if self.m.l == 2 { return }
        self.slab(w, "Metal", a, b, 0.05, 0.13, z0, z1, "teu");
        self.face(w, ["Black", "Green", "Black", "Red"][k % 4], a + 0.05, b - 0.05, 0.15, z0 + 0.05, z1 - 0.05);
        if b - a < 1.8 { return }
        let c = w.p((a + b) / 2.0, 0.15, (z0 + z1) / 2.0);
        self.info.boards.push(Board { x: c[0], y: c[1], z: c[2], face: w.o[1].atan2(w.o[0]), w: b - a - 0.1, h: z1 - z0 - 0.1 })
    }
    /// a plain canvas awning with a straight fall and a short valance
    fn awning(&mut self, w: &Wall, u0: f64, u1: f64, z: f64, out: f64, m: &str) {
        let (o, z1, z2) = (0.08, z - out * 0.55, z - out * 0.55 - 0.26);
        self.m.quad(m, w.p(u0, out, z1), w.p(u1, out, z1), w.p(u1, o, z), w.p(u0, o, z));
        self.face(w, m, u0, u1, out, z2, z1);
        if !self.m.near() { return }
        self.face(w, "Trim", u0, u1, out + 0.01, z2 + 0.05, z2 + 0.09);
        self.m.quad(m, w.p(u0, o, z - 0.03), w.p(u1, o, z - 0.03), w.p(u1, out - 0.02, z1 - 0.03), w.p(u0, out - 0.02, z1 - 0.03));
        self.m.quad(m, w.p(u1, out - 0.02, z2), w.p(u0, out - 0.02, z2), w.p(u0, out - 0.02, z1), w.p(u1, out - 0.02, z1));
        for (u, d) in [(u0, 0.02), (u1, -0.02)] {
            let t = [w.p(u, o, z), w.p(u, o, z2 + 0.2), w.p(u, out, z2), w.p(u, out, z1)];
            let r: Vec<V3> = t.iter().rev().map(|p| [p[0] + w.d[0] * d, p[1] + w.d[1] * d, p[2]]).collect();
            if d > 0.0 { self.m.poly(m, &t); self.m.poly(m, &r) } else { let t: Vec<V3> = t.iter().rev().copied().collect(); let r: Vec<V3> = r.iter().rev().copied().collect(); self.m.poly(m, &t); self.m.poly(m, &r) }
        }
    }
    /// things in the window: hats, boxes, a dress on a stand, a stack of tins
    fn goods(&mut self, w: &Wall, u: f64, o: f64, z: f64, k: usize, i: usize) {
        let c = w.q(u, o);
        let m = ["Red", "Trim", "Green", "Wood"][(k + i) % 4];
        let (ax, ay) = (up3(w.d), [-w.o[0], -w.o[1], 0.0]);
        match k % 4 {
            0 => { self.lathe(&["Steel"], c, z, &[[0.05, 0.0], [0.05, 0.5]], 4, false); self.lathe(&[m], c, z + 0.5, &[[0.32, 0.0], [0.2, 0.05], [0.17, 0.24]], 7, true) }
            1 => { self.m.obox("Wood", [c[0], c[1], z], ax, ay, UP, 0.7, 0.45, 0.45, "b"); self.m.obox(m, [c[0], c[1], z + 0.45], ax, ay, UP, 0.4, 0.3, 0.35, "b") }
            2 => { self.lathe(&["Steel"], c, z, &[[0.04, 0.0], [0.04, 0.42]], 3, false); self.lathe(&[m], c, z + 0.4, &[[0.27, 0.0], [0.12, 0.5], [0.2, 0.84], [0.06, 0.96]], 6, true) }
            _ => for j in 0..3 { let h = 0.24; self.lathe(&[["Red", "Trim", "Green"][j]], c, z + h * j as f64, &[[0.3 - 0.07 * j as f64, 0.0], [0.3 - 0.07 * j as f64, h]], 7, true) },
        }
    }
    fn lamp(&mut self, w: &Wall, u: f64, z: f64, o: f64) {
        if !self.m.near() { return }
        self.slab(w, "Steel", u - 0.04, u + 0.04, o, o + 0.2, z + 0.1, z + 0.17, "teu");
        let c = w.q(u, o + 0.22);
        self.lathe(&["Glow", "Steel"], c, z - 0.2, &[[0.1, 0.0], [0.12, 0.3], [0.2, 0.3], [0.05, 0.42]], 6, true)
    }
    /// `lv` glazed leaves in a steel frame, lights over them up to `top`; `solid`: painted steel leaves
    #[allow(clippy::too_many_arguments)]
    fn door(&mut self, w: &Wall, u: f64, o: f64, wd: f64, h: f64, top: f64, lv: usize, solid: bool) {
        let (a, b, m) = (u - wd / 2.0, u + wd / 2.0, "Metal");
        if self.m.l > 0 { if solid { self.face(w, "Green", a, b, o, 0.05, h); self.glass(w, a, b, o, h, top) } else { self.glass(w, a, b, o, 0.05, top) } return }
        for x in [a, b] { self.slab(w, m, x - 0.06, x + 0.06, o - 0.02, o + 0.1, 0.05, top, "e") }
        self.slab(w, m, a, b, o - 0.02, o + 0.1, h, h + 0.1, "tu");
        self.glass(w, a, b, o, h + 0.1, top);
        if solid { self.face(w, "Green", a, b, o + 0.03, 0.05, h); self.glass(w, u - wd * 0.2, u + wd * 0.2, o + 0.04, 1.35, h - 0.3); return }
        self.glass(w, a, b, o, 0.05, h);
        for q in 0..lv {
            let (x0, x1) = (a + wd * q as f64 / lv as f64, a + wd * (q + 1) as f64 / lv as f64);
            self.slab(w, m, x0, x1, o, o + 0.05, 0.05, 0.3, "t");
            for x in [x0 + 0.05, x1 - 0.05] { self.slab(w, m, x - 0.05, x + 0.05, o, o + 0.05, 0.3, h, "e") }
            self.slab(w, m, x0 + 0.1, x1 - 0.1, o + 0.05, o + 0.1, 1.02, 1.08, "tu");
        }
    }
    /// A bay for lorries: a steel door in panels with a row of lights, or, rolled up, a lit hall with crates.
    fn gate(&mut self, w: &Wall, a: f64, b: f64, open: bool) {
        let (o, n) = (-0.34, cnt((b - a) / 1.0).max(2));
        let step = |j: i64| a + (b - a) * j as f64 / n as f64;
        if open {
            let bk = -2.6;
            if self.m.near() {
                for (u, r) in [(a, true), (b, false)] { self.side(w, "Lit", u, bk, -0.3, 0.0, HG, r) }
                self.m.quad("Pave", w.p(a, -0.3, 0.06), w.p(b, -0.3, 0.06), w.p(b, bk, 0.06), w.p(a, bk, 0.06));
                self.m.quad("Glow", w.p(a, bk, HG), w.p(b, bk, HG), w.p(b, -0.3, HG), w.p(a, -0.3, HG));
                for (j, (s, h)) in [(0.95, 0.9), (0.7, 0.62), (0.8, 0.75)].into_iter().enumerate() { let q = w.q(a + 0.7 + j as f64 * 1.05, bk + 0.75); if a + 1.2 + j as f64 * 1.05 < b { self.m.obox("Wood", at(q, 0.06), up3(w.d), [-w.o[0], -w.o[1], 0.0], UP, s, 0.8, h, "b") } }
                self.slab(w, "Steel", a, b, o, o + 0.1, HG - 0.42, HG, "u");
            }
            self.face(w, "Lit", a, b, bk, 0.0, HG);
        } else {
            self.face(w, "Gate", a, b, o, 0.05, HG);
            self.glass(w, a + 0.12, b - 0.12, o + 0.02, 1.75, 2.25);
            if self.m.near() {
                for j in 1..n { let u = step(j); self.face(w, "Gate", u - 0.09, u + 0.09, o + 0.03, 1.75, 2.25) }
                for z in [0.6, 1.15, 1.7, 2.25, 2.8] { self.slab(w, "Steel", a, b, o, o + 0.025, z, z + 0.045, "t") }
            }
        }
        for u in [a, b - 0.16] { self.slab(w, "Steel", u, u + 0.16, -0.34, 0.03, 0.05, HG, "e") } // iron guards on the piers
        if self.m.near() { for u in [a + 0.1, b - 0.1] { let c = w.q(u, 0.3); self.lathe(&["Steel", "Steel", "Trim"], c, 0.05, &[[0.13, 0.0], [0.13, 0.75], [0.13, 0.95]], 6, true) } }
    }
    /// A thin steel roof over the way in, round at its two free corners, lit from below, hung from two rods.
    fn canopy(&mut self, w: &Wall, u0: f64, u1: f64, out: f64, z: f64) {
        if self.m.l == 2 { return }
        let r = (out * 0.6).min((u1 - u0) * 0.3);
        let k = self.m.pick(5, 3, 1);
        let ring = |s: f64| -> Vec<V2> {
            let arc = |e: f64, c: f64, q: i64| { let t = PI / 2.0 * q as f64 / k as f64; w.q(c + e * (r - s) * t.cos(), out - r + (r - s) * t.sin()) };
            let mut p = vec![w.q(u0 + s, 0.0)];
            p.extend((0..=k).map(|q| arc(-1.0, u0 + r, q)));
            p.extend((0..=k).rev().map(|q| arc(1.0, u1 - r, q)));
            p.push(w.q(u1 - s, 0.0));
            p
        };
        let (a, b) = (ring(0.0), ring(0.2));
        let n = a.len();
        for i in 0..n - 1 { self.m.quad("Steel", at(a[i], z), at(a[i + 1], z), at(a[i + 1], z + 0.34), at(a[i], z + 0.34)) }
        self.flat("Roof", &a, z + 0.34);
        if !self.m.near() { return }
        let c = ring(-0.012); // a pale line round its edge
        for i in 0..n - 1 { self.m.quad("Trim", at(c[i], z + 0.12), at(c[i + 1], z + 0.12), at(c[i + 1], z + 0.2), at(c[i], z + 0.2)) }
        let under: Vec<V3> = a.iter().rev().map(|q| at(*q, z)).collect(); self.m.poly("Steel", &under);
        let under: Vec<V3> = b.iter().rev().map(|q| at(*q, z - 0.01)).collect(); self.m.poly("Glow", &under);
    }
    /// The way in between u0 and u1 of a front: a pale stone portal, polished stone in the porch, two leaves, a canopy.
    fn entry(&mut self, w: &Wall, u0: f64, u1: f64, top: f64) {
        let (dp, j) = (-1.5, 0.42);
        let (a, b) = (u0 + j, u1 - j);
        let c = (a + b) / 2.0;
        self.info.doors.insert(0, w.q(c, dp));
        if self.m.l == 2 { self.face(w, "LobbyF", u0, u1, 0.02, 0.0, HG); return self.face(w, "Band", u0, u1, 0.1, HG, top) }
        for (x0, x1) in [(u0, a), (b, u1)] { self.slab(w, "Band", x0, x1, -0.4, 0.16, 0.0, HG, "e"); if self.m.near() { self.slab(w, "Plinth", x0 - 0.02, x1 + 0.02, -0.4, 0.2, 0.0, 0.62, "te") } }
        self.slab(w, "Band", u0, u1, -0.4, 0.16, HG, top, "te");
        if self.m.near() {
            self.slab(w, "Band", u0 - 0.06, u1 + 0.06, 0.0, 0.24, top - 0.16, top + 0.04, "teu");
            for q in 0..3 { let x = 0.1 + 0.1 * q as f64; for u in [u0 + x, u1 - x] { self.slab(w, "Stone", u - 0.02, u + 0.02, 0.16, 0.19, 0.62, HG, "e") } }
            for (u, r) in [(a, true), (b, false)] { self.side(w, "Plinth", u, dp - 0.1, -0.35, 0.05, HG, r) }
            self.m.quad("Glow", w.p(a, dp - 0.1, HG), w.p(b, dp - 0.1, HG), w.p(b, 0.1, HG), w.p(a, 0.1, HG));
            self.slab(w, "Plinth", a, b, dp, 0.3, 0.05, 0.1, "te");
            for u in [u0 + 0.21, u1 - 0.21] { self.lamp(w, u, 2.15, 0.19) }
        }
        let wd = (b - a - 0.12).min(2.3);
        if b - a - wd > 0.3 { self.glass(w, a, b, dp - 0.02, 0.05, HG) } else { self.face(w, "Plinth", a, b, dp - 0.03, 0.05, HG) }
        self.door(w, c, dp, wd, 2.35, HG, if wd > 1.6 { 2 } else { 1 }, false);
        self.canopy(w, u0 - 0.1, u1 + 0.1, 1.2, HG - 0.12);
    }
    // ------------------------------------------------ bays and the stair tower
    /// A front that stands `out` of the wall, with the wall's bands: `rows` of windows between brick piers, and over a row
    /// the pale `lines` (from, high, paint) round its three sides. From z0 to z1, and its two sides `deep`.
    #[allow(clippy::too_many_arguments)]
    fn banded(&mut self, t: &Wall, u0: f64, u1: f64, deep: f64, out: f64, z0: f64, z1: f64, rows: &[V2], lines: &[(f64, f64, M4)]) {
        for (u, r) in [(u0, false), (u1, true)] { self.side(t, "Wall", u, -deep, 0.0, z0, z1, r) }
        let (l, near) = (self.m.l, self.m.near());
        // where it stands far enough out the ribbons go round it, or its sides would be a column of brick from top to bottom
        let e = self.m.pick(0.02, 0.03, 0.05);
        for r in rows.iter().filter(|r| out > 0.7 && r[1] <= self.top) { for (u, a, b) in [(u0 - e, -out, -0.30), (u1 + e, -0.30, -out)] {
            let v = out - 0.30;
            self.m.quad_uv("Glass", t.p(u, a, r[0]), t.p(u, b, r[0]), t.p(u, b, r[1]), t.p(u, a, r[1]), [[0.0, r[0]], [v, r[0]], [v, r[1]], [0.0, r[1]]], [v, self.top]);
        } }
        for (z, h, m) in lines {
            if l == 2 { self.face(t, m, u0, u1, E, *z, z + h) } else { self.slab(t, m, u0 - E, u1 + E, -out, E, *z, z + h, "teu") }
        }
        // the brick over a line, where one lies at the foot of it
        let foot = |a: f64| lines.iter().find(|q| (q.0 - a).abs() < 0.01).map_or(a, |q| q.0 + q.1);
        if rows.is_empty() { return self.face(t, "Wall", u0, u1, 0.0, foot(z0), z1) }
        let (za, zb) = (rows[0][0], rows[rows.len() - 1][1]);
        self.face(t, "Wall", u0, u1, 0.0, foot(z0), za);
        if z1 - foot(zb) > 0.01 { self.face(t, "Wall", u0, u1, 0.0, foot(zb), z1) }
        // (slim piers: a broad one would be a column of brick across the ribbons)
        let k = cnt((u1 - u0) / 2.6).max(2);
        let p = ((u1 - u0) * 0.07).min(0.30);
        let s = (u1 - u0 - p * (k + 1) as f64) / k as f64;
        let deep = -REC - 0.04;
        self.glass(t, u0 + 0.02, u1 - 0.02, deep, za, zb);
        for i in 0..=k { let a = u0 + (p + s) * i as f64; self.face(t, "Wall", a, a + p, 0.0, za, zb) }
        if l == 2 { for r in rows.windows(2) { self.face(t, "Wall", u0, u1, 0.02, foot(r[0][1]), r[1][0]) } return }
        for i in 0..k {
            let a = u0 + p + (p + s) * i as f64;
            let b = a + s;
            self.side(t, "Wall", a, deep, 0.0, za, zb, true);
            self.side(t, "Wall", b, deep, 0.0, za, zb, false);
            for r in rows.windows(2) { self.face(t, "Wall", a, b, 0.0, foot(r[0][1]), r[1][0]) }
            for r in rows {
                if near { self.m.quad("Edge", t.p(a, 0.0, r[0]), t.p(b, 0.0, r[0]), t.p(b, deep, r[0] + 0.03), t.p(a, deep, r[0] + 0.03)) }
                // the sash of the ribbons
                let n = cnt(s / self.unit).max(1);
                for j in 1..n { self.bar(t, a + s * j as f64 / n as f64, deep, r[0], r[1]) }
                if !near { continue }
                let z = r[0] + (r[1] - r[0]) * 0.68;
                self.face(t, "Steel", a, b, deep + 0.05, z - 0.045, z + 0.045);
                self.m.fine = true;
                let z = r[0] + (r[1] - r[0]) * 0.34;
                self.face(t, "Steel", a, b, deep + 0.03, z - 0.025, z + 0.025);
                if n == 1 || !self.lean { for j in 0..n { let u = a + s * (j as f64 + 0.5) / n as f64; self.face(t, "Steel", u - 0.025, u + 0.025, deep + 0.03, r[0], r[1]) } }
                self.m.fine = false;
            }
        }
    }
    /// The windows of the floors under the line of floor g, and the pale edges between them, as the wall beside has them.
    fn courses(&self, g: i64) -> (Vec<V2>, Vec<(f64, f64, M4)>) {
        ((1..g).map(|f| [zf(f) + SILL, zf(f + 1) - HEAD]).collect(), (2..g).map(|f| (zf(f) - HEAD, EDGE, "Edge")).collect())
    }
    /// One mark of a side; `g`: the floors of the lowest tier, `one`: it is the only tier and ends in the crown.
    fn mark(&mut self, w: &Wall, (u0, u1, kind): Mark, g: i64, one: bool) {
        let (zr, entry) = (zf(g), w.o[1] < -0.9 && (u0 + u1 - w.l).abs() < 0.1);
        let z0 = if g == 1 { BG } else { zr - HEAD };
        match kind {
            Kind::Portal => self.entry(w, u0, u1, if self.n > 1 { BG + 0.55 } else { BG }),
            Kind::Bay => {
                let t = w.out(BAY);
                let top = if one { z0 } else { zr + 1.45 };
                let foot = if entry { (BG + 0.55).min(top) } else { HG };
                let (rows, mut lines) = self.courses(g);
                if !entry { lines.push((HG, BG - HG, "Band")) }
                if !one { lines.push((z0, EDGE, "Band")) }
                self.banded(&t, u0, u1, BAY, BAY, foot, top, &rows, &lines);
                if one && (w.o[0] > 0.5 || w.o[1] < -0.5) { // the crown runs across it; over that a taller piece of parapet
                    let c = zr + 1.62;
                    self.slab(w, "Wall", u0, u1, -0.34, 0.06, c, c + 0.55, "eb");
                    self.slab(w, "Band", u0 - 0.05, u1 + 0.05, -0.4, 0.18, c + 0.55, c + 0.8, "teb");
                } else if !one { self.slab(w, "Band", u0 - 0.05, u1 + 0.05, -0.4, BAY + 0.06, top, top + 0.25, "teb"); self.slab(w, "Wall", u0, u1, -0.34, 0.0, zr, top, "eb") }
                if entry { self.jambs(&t, u0, u1, BAY, foot); return self.entry(&t, u0 + 0.5, u1 - 0.5, foot) }
                self.foot(&t, u0, u1, BAY)
            }
            Kind::Tower => self.tower(w, u0, u1, zr),
        }
    }
    /// the wall either side of an entrance that stands out of the front, down to the street: the base of the house in stone, its pale
    /// band, brick
    fn jambs(&mut self, t: &Wall, u0: f64, u1: f64, deep: f64, foot: f64) {
        for (u, r) in [(u0, false), (u1, true)] { for (m, z, y) in [("Stone", 0.0, HG), ("Band", HG, BG), ("Wall", BG, foot)] { self.side(t, m, u, -deep - 0.1, 0.0, z, y, r) } }
        for (a, b) in [(u0, u0 + 0.5), (u1 - 0.5, u1)] { for (m, z, y) in [("Stone", 0.0, HG), ("Band", HG, BG), ("Wall", BG, foot)] { self.face(t, m, a, b, 0.0, z, y) } if self.m.near() { self.slab(t, "Plinth", a - 0.03, b + 0.03, -deep, 0.05, 0.0, 0.62, "te") } }
    }
    /// the foot of a brick bay without an entrance: a steel door between two solid piers
    fn foot(&mut self, t: &Wall, u0: f64, u1: f64, deep: f64) {
        let c = (u0 + u1) / 2.0;
        for (u, r) in [(u0, false), (u1, true)] { self.side(t, "Stone", u, -deep, 0.0, 0.0, HG, r) }
        if self.m.l == 2 { return self.face(t, "Stone", u0, u1, 0.0, 0.0, HG) }
        for (a, b) in [(u0, c - 0.7), (c + 0.7, u1)] { self.slab(t, "Stone", a, b, -0.3, 0.0, 0.0, HG, "e"); if self.m.near() { self.slab(t, "Plinth", a - 0.03, b + 0.03, -0.3, 0.05, 0.0, 0.62, "te") } }
        self.door(t, c, -0.25, 1.4, 2.35, HG, 1, true);
        self.lamp(t, c + 1.1, 2.4, 0.0);
    }
    /// The stair tower over the entrance, a floor higher than the roof behind it: the bands of the wall go on round it, its pale frieze
    /// under the roof line too, so only its shadow tells it from the front.
    fn tower(&mut self, w: &Wall, u0: f64, u1: f64, zr: f64) {
        let t = w.out(OUT);
        let deep = self.deep() + OUT;
        let rise = if self.n < 3 { 3.4 } else { 5.6 };
        let (foot, top) = (BG + 0.55, zr + rise);
        let (mut rows, mut lines) = self.courses(self.n);
        let brim = if self.n > 1 { (zr - HEAD, 1.2) } else { (foot, 0.65) };
        lines.push((brim.0, brim.1, "Band"));
        let sill = brim.0 + brim.1 + 0.5;
        if top - 1.75 - sill > 0.8 { rows.push([sill, top - 1.75]) }
        self.banded(&t, u0, u1, deep, OUT, foot, top - 0.3, &rows, &lines);
        self.slab(&t, "Wall", u0, u1, -deep, -deep + 0.01, zr, top - 0.3, "b");
        // its head: a pale line, a pale coping, piers that run up past it
        let ring = |o: f64| -> Vec<V2> { [[u0 - o, o], [u1 + o, o], [u1 + o, -deep - o], [u0 - o, -deep - o]].iter().map(|q| t.q(q[0], q[1])).rev().collect() };
        let hoop = |g: &mut Self, m: &str, o: f64, a: f64, b: f64| { let r: Vec<V2> = ring(o).into_iter().rev().collect(); g.m.prism(m, &r, a, b, None, None) };
        hoop(self, "Band", 0.07, top - 1.35, top - 1.0);
        hoop(self, "Band", 0.1, top - 0.35, top);
        let r: Vec<V2> = ring(0.1).into_iter().rev().collect();
        self.flat("Band", &r, top);
        let r: Vec<V2> = ring(-0.35).into_iter().rev().collect();
        self.flat("Roof", &r, top + 0.02);
        self.jambs(&t, u0, u1, OUT, foot);
        self.entry(&t, u0 + 0.5, u1 - 0.5, foot);
    }
    // ------------------------------------------------ the roof
    /// Gravel behind the parapet, rows of low rooflights over the lofts, and one thing that stands over the roof line: the
    /// tank house of shape 1, the lift house of shape 2; shape 3 has its tower.
    fn roof(&mut self, rg: &Ring, z: f64, tower: Option<Mark>) {
        let [w, d] = rg.size();
        let (cx, cy) = ((rg.b[0] + rg.b[2]) / 2.0, (rg.b[1] + rg.b[3]) / 2.0);
        let (hw, hd) = (cl(w * 0.24, 2.6, 8.0).min(w * 0.45) / 2.0, cl(d * 0.24, 2.6, 7.5).min(d * 0.45) / 2.0);
        let (c, mut keep) = ([cx - w * 0.06, cy + d * 0.1], vec![]); // what the rooflights keep clear of
        if let Some(t) = tower { let x = rg.side(0).a[0]; keep.push([x + t.0, rg.b[1], x + t.1, rg.b[1] + self.deep()]) }
        else if self.n > 2 {
            keep.push([c[0] - hw, c[1] - hd, c[0] + hw, c[1] + hd]);
            if self.lot.shape == 1 { let h = 3.2; self.house(c, hw, hd, z, h); let r = cl(hw.min(hd) * 0.72, 1.0, 2.1); self.tank(c, z + h + 0.12, r, r * 1.8) } else { self.house(c, hw, hd, z, 2.9) }
        }
        // rooflights lie across the longer side, in rows; a vent pipe between two of them
        let (long, l, b) = (w >= d, w.max(d) - 3.4, w.min(d) - 3.4);
        let (n, k) = (cnt(l / 6.4).clamp(1, 7), cnt(b / 17.0).clamp(1, 3));
        let len = (b / k as f64 * 0.55).min(9.0);
        if len < 1.2 { return }
        for i in 0..n { for j in 0..k {
            let (u, v) = (l * ((i as f64 + 0.5) / n as f64 - 0.5), b * ((j as f64 + 0.5) / k as f64 - 0.5));
            let (x, y, a, b) = if long { (cx + u, cy + v, 0.8, len / 2.0) } else { (cx + v, cy + u, len / 2.0, 0.8) };
            let q = [x - a, y - b, x + a, y + b];
            let free = |m: f64| !keep.iter().any(|k| q[0] < k[2] + m && q[2] > k[0] - m && q[1] < k[3] + m && q[3] > k[1] - m);
            if free(1.6) { self.rooflight(q, z, !long) }
            if free(0.3) && i + 1 < n && self.m.mid() { let e = l / n as f64 / 2.0; let c = if long { [x + e, y + if i % 2 == 0 { b * 0.7 } else { -b * 0.6 }] } else { [x + if i % 2 == 0 { a * 0.7 } else { -a * 0.6 }, y + e] }; self.vent(c, z, (i + j) % 3 == 0, &keep) }
        } }
    }
    /// how far the tower runs back over the roof, from the wall
    fn deep(&self) -> f64 { cl(self.lot.d * 0.24, 3.4, 7.5) }
    /// a pitched rooflight on a tarred kerb, lower than the parapet; `along`: its ridge runs east
    fn rooflight(&mut self, q: [f64; 4], z: f64, along: bool) {
        let (z0, z1) = (z + 0.35, z + 0.95);
        if self.m.l == 2 { return self.flat("LightF", &rect(q[0], q[1], q[2], q[3]), z + 0.5) }
        self.m.prism("Flash", &rect(q[0], q[1], q[2], q[3]), z, z0, None, None);
        // its four corners from the start of one long side, and the two ends of the ridge
        let p: [V3; 4] = if along { [[q[0], q[1], z0], [q[2], q[1], z0], [q[2], q[3], z0], [q[0], q[3], z0]] } else { [[q[2], q[1], z0], [q[2], q[3], z0], [q[0], q[3], z0], [q[0], q[1], z0]] };
        let mid = |a: V3, b: V3| [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0, z1];
        let (e, f) = (mid(p[0], p[3]), mid(p[1], p[2]));
        let l = hyp([p[0][0], p[0][1]], [p[1][0], p[1][1]]);
        for (a, b, c, d) in [(p[0], p[1], f, e), (p[2], p[3], e, f)] { self.m.quad_uv("Glass", a, b, c, d, [[0.0, z0], [l, z0], [l, z1], [0.0, z1]], [l, self.top]) }
        self.m.poly("Flash", &[p[1], p[2], f]);
        self.m.poly("Flash", &[p[3], p[0], e]);
        if !self.m.near() { return }
        let n = cnt(l / 0.8).max(2);
        for s in [0, 2] { for i in 0..=n {
            let (t, u) = (i as f64 / n as f64, up3([(p[1][0] - p[0][0]) / l * 0.03, (p[1][1] - p[0][1]) / l * 0.03]));
            let (a, b) = if s == 0 { (lerp(p[0], p[1], t), lerp(e, f, t)) } else { (lerp(p[3], p[2], t), lerp(e, f, t)) };
            let g = |p: V3, k: f64| [p[0] + u[0] * k, p[1] + u[1] * k, p[2] + 0.03];
            if s == 0 { self.m.quad("Steel", g(a, -1.0), g(a, 1.0), g(b, 1.0), g(b, -1.0)) } else { self.m.quad("Steel", g(a, 1.0), g(a, -1.0), g(b, -1.0), g(b, 1.0)) }
        } }
    }
    /// a small vent: a cowl on a pipe, or a plain pipe
    fn vent(&mut self, c: V2, z: f64, big: bool, keep: &[[f64; 4]]) {
        if keep.iter().any(|k| c[0] < k[2] + 0.6 && c[0] > k[0] - 0.6 && c[1] < k[3] + 0.6 && c[1] > k[1] - 0.6) { return }
        if big { self.lathe(&["Zinc"], c, z, &[[0.28, 0.0], [0.28, 0.55], [0.5, 0.6], [0.42, 0.82], [0.1, 0.98]], self.m.pick(8, 5, 4), true) }
        else if self.m.near() { self.lathe(&["Steel"], c, z, &[[0.09, 0.0], [0.09, 0.8]], 5, true) }
    }
    /// a plain brick house on the roof: a coping, a door, louvres
    fn house(&mut self, c: V2, hw: f64, hd: f64, z: f64, h: f64) {
        let r = rect(c[0] - hw, c[1] - hd, c[0] + hw, c[1] + hd);
        self.m.prism("Wall", &r, z, z + h, None, None);
        let o = rect(c[0] - hw - 0.08, c[1] - hd - 0.08, c[0] + hw + 0.08, c[1] + hd + 0.08);
        self.m.prism("Band", &o, z + h - 0.18, z + h + 0.12, Some("Roof"), None);
        if !self.m.mid() { return }
        let (s, e) = (Wall::new(r[0], [1.0, 0.0], 2.0 * hw), Wall::new(r[1], [0.0, 1.0], 2.0 * hd));
        self.face(&s, "Green", 0.5, 1.45, 0.02, z + 0.1, z + 2.15);
        let n = cnt((2.0 * hd - 0.8) / 1.9).max(1);
        for j in 0..n { let u = 2.0 * hd * (j as f64 + 0.5) / n as f64; self.glass(&e, u - 0.5, u + 0.5, 0.02, z + 1.2, z + 2.3); if self.m.near() { self.slab(&e, "Band", u - 0.56, u + 0.56, 0.0, 0.08, z + 1.1, z + 1.2, "teu"); self.face(&e, "Steel", u - 0.03, u + 0.03, 0.04, z + 1.2, z + 2.3) } }
    }
    /// a wooden water tank on steel legs
    fn tank(&mut self, c: V2, z: f64, r: f64, h: f64) {
        let (n, leg) = (self.m.pick(14, 8, 6), 1.5);
        let k = r * 0.74;
        for (sx, sy) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] { self.m.bx("Steel", c[0] + sx * k - 0.12, c[1] + sy * k - 0.12, z, c[0] + sx * k + 0.12, c[1] + sy * k + 0.12, z + leg, "bt") }
        if self.m.l == 2 { self.m.bx("Steel", c[0] - k, c[1] - k, z, c[0] + k, c[1] + k, z + leg, "bt") }
        if self.m.near() {
            for s in [-1.0, 1.0] { for (a, b) in [(-1.0, 1.0), (1.0, -1.0)] { // braces
                let l = (2.0 * k).hypot(leg - 0.3);
                let (dx, dz) = (2.0 * k / l, (leg - 0.3) / l);
                self.m.obox("Steel", [c[0] + a * k, c[1] + s * k, z + 0.15], [dz, 0.0, -b * dx], [0.0, 1.0, 0.0], [b * dx, 0.0, dz], 0.07, 0.07, l, "bt");
                self.m.obox("Steel", [c[0] + s * k, c[1] + a * k, z + 0.15], [1.0, 0.0, 0.0], [0.0, dz, -b * dx], [0.0, b * dx, dz], 0.07, 0.07, l, "bt");
            } }
            self.m.bx("Steel", c[0] - r, c[1] - r * 0.8, z + leg - 0.2, c[0] + r, c[1] + r * 0.8, z + leg, "");
        }
        let z = z + leg;
        self.lathe(&["WoodR"], c, z, &[[r, 0.0], [r * 0.96, h]], n, false);
        if self.m.near() { for t in [0.06, 0.26, 0.5, 0.78] { let q = r * (1.0 - 0.04 * t) + 0.025; self.lathe(&["Steel"], c, z + h * t, &[[q, 0.0], [q, 0.07]], n, false) } }
        self.lathe(&["Zinc"], c, z + h - 0.06, &[[r * 1.08, 0.0], [r * 1.08, 0.08], [0.12, r * 0.6]], n, true);
    }
}
