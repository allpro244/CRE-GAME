//! WAREHOUSE LOFTS, after Empire Stores, Brooklyn (1885), and the Puck Building, New York (1886): heavy brick walls with
//! rows of arched openings, iron shutters folded back beside them, loading doors stacked under a hoist beam. The roof is
//! what the player sees most, so each shape is a roof: a flat one behind a straight cornice with a stepped gable in the
//! middle, one low roof of slates over a carriage arch, or a garden behind a cornice with a pointed corner tower. Always one
//! block from lot line to lot line. One bay carries everything: a window with its two shutters just fills it.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const GH: f64 = 4.6; // the ground floor
const FL: f64 = 3.55;
const DEEP: f64 = 0.40; // how thick the wall shows in an opening
const RING: f64 = 0.30; // the stone arch round it
const PIER: f64 = 0.26; // how far the great piers stand out
const EAVE: f64 = 0.42; // how far the corbelled cornice stands out
/// how high the loading dock stands
const DOCK: f64 = 0.82;
const LIP: f64 = 0.24;
const OUT: f64 = 0.5; // how far a gatehouse and a pavilion stand before the wall: further than its cornice
/// a slope of slates from its eave up, in bands of two greys; the last line is all of it from afar
const SLATES: [(f64, f64, &str); 6] = [(0.0, 0.14, "Roof"), (0.14, 0.24, "RoofB"), (0.24, 0.56, "Roof"), (0.56, 0.66, "RoofB"), (0.66, 1.0, "Roof"), (0.0, 1.0, "RoofM")];
const Z: V3 = [0.0, 0.0, 1.0];

/// A local frame: u along, v up the face, h out of it. Also used lying down, for a roof: u across, v along the ridge, h up.
#[derive(Clone, Copy)]
struct Pl { o: V3, x: V3, y: V3, z: V3 }
impl Pl {
    fn new(o: V3, x: V3, y: V3) -> Pl { let (x, y) = (norm(x), norm(y)); Pl { o, x, y, z: cross(x, y) } }
    fn wall(a: V2, d: V2) -> Pl { Pl::new([a[0], a[1], 0.0], [d[0], d[1], 0.0], Z) }
    fn p(&self, u: f64, v: f64, h: f64) -> V3 { [0, 1, 2].map(|i| self.o[i] + self.x[i] * u + self.y[i] * v + self.z[i] * h) }
    /// the same frame, moved
    fn to(&self, u: f64, v: f64, h: f64) -> Pl { Pl { o: self.p(u, v, h), ..*self } }
}
/// Chance for one piece, seeded by where it stands: a piece that one level of detail leaves out never moves another.
struct Dice(u64);
impl Dice {
    fn at(p: V3) -> Dice { let mut d = Dice(p.iter().fold(11, |h, v| (h ^ ((v * 50.0).round() as i64 as u64)).wrapping_mul(0x0000_0100_0000_01b3).rotate_left(23))); d.f(); d }
    fn f(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let v = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((v ^ (v >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn u(&mut self, a: f64, b: f64) -> f64 { a + (b - a) * self.f() }
    fn n(&mut self, k: usize) -> usize { ((self.f() * k as f64) as usize).min(k.max(1) - 1) }
}
/// An opening: its middle, half its width, sill, where the arch springs, how high the arch rises.
#[derive(Clone, Copy)]
struct Op { c: f64, r: f64, zb: f64, zs: f64, rise: f64 }
impl Op {
    fn round(c: f64, r: f64, zb: f64, crown: f64) -> Op { Op { c, r, zb, zs: crown - r, rise: r } }
    fn a(&self) -> f64 { self.c - self.r }
    fn b(&self) -> f64 { self.c + self.r }
    fn top(&self) -> f64 { self.zs + self.rise }
    /// the head, left to right, `by` further out
    fn arc(&self, by: f64, n: usize) -> Vec<V2> {
        let q = (self.r * self.r + self.rise * self.rise) / (2.0 * self.rise);
        let t = (self.r / q).min(1.0).asin();
        (0..=n).map(|i| { let s = -t + 2.0 * t * i as f64 / n as f64; [self.c + (q + by) * s.sin(), self.top() - q + (q + by) * s.cos()] }).collect()
    }
    /// its whole outline, counter-clockwise from the bottom left
    fn ring(&self, by: f64, n: usize) -> Vec<V2> { let mut p = vec![[self.a() - by, self.zb], [self.b() + by, self.zb]]; p.extend(self.arc(by, n).into_iter().rev()); p }
}
/// what a bay holds: on the ground floor, and above it
#[derive(Clone, Copy, PartialEq, Debug)]
enum G { Dock, Gate, Door, Shop(bool), Arcade, Bistro, Win }
#[derive(Clone, Copy, PartialEq)]
enum Face { Street, Back }
/// The gatehouse of shape 2: where it starts, how wide it is, how many floors the arch takes, and the arch.
struct Gate { x: f64, w: f64, up: usize, o: Op }
/// One wall: n bays between two corner piers, floors f0 to f1.
#[derive(Clone)]
struct Side { pl: Pl, l: f64, c0: f64, c1: f64, n: usize, f0: usize, f1: usize, tone: &'static str, face: Face, load: Vec<usize>, g: Vec<G>, wide: f64, bare: bool,
    /// piers run up to one great arch over each bay, under the cornice (shape 3)
    tall: bool }
impl Side {
    fn bay(&self) -> f64 { (self.l - self.c0 - self.c1) / self.n as f64 }
    fn u(&self, i: usize) -> f64 { self.c0 + self.bay() * i as f64 }
    fn mid(&self, i: usize) -> f64 { self.u(i) + self.bay() / 2.0 }
    /// the great arch between two piers on the top floor, which starts at z0
    fn great(&self, z0: f64) -> Op { let r = self.bay() / 2.0 - 0.25; let rise = r.min(1.4); Op { c: 0.0, r, zb: z0, zs: z0 + 2.66 - rise, rise } }
}
/// A pitched roof: `pl` lies flat (u across, v along the ridge, h up); eaves at u0 and u1, ridge at um. The left eave
/// may lie at a height of its own (z0).
#[derive(Clone, Copy)]
struct Roof { pl: Pl, u0: f64, u1: f64, um: f64, len: f64, ze: f64, z0: f64, zr: f64 }
impl Roof {
    /// The slope on one side as a frame: along the eave, up the slope, out of it; and how long the slope is.
    fn slope(&self, right: bool) -> (Pl, f64) {
        let (e, v, z) = if right { (self.u1, 0.0, self.ze) } else { (self.u0, self.len, self.z0) };
        let (o, t) = (self.pl.p(e, v, z), self.pl.p(self.um, v, self.zr));
        let up = sub(t, o);
        (Pl::new(o, mul(self.pl.y, if right { 1.0 } else { -1.0 }), up), dot(up, up).sqrt())
    }
    /// The wall line under that eave: along it, up, out.
    fn eave(&self, right: bool) -> Pl { let (e, v) = if right { (self.u1, 0.0) } else { (self.u0, self.len) }; Pl::new(self.pl.p(e, v, 0.0), mul(self.pl.y, if right { 1.0 } else { -1.0 }), self.pl.z) }
    fn tan(&self, right: bool) -> f64 { (self.zr - self.ze) / (if right { self.u1 - self.um } else { self.um - self.u0 }) }
}
fn rnd(x: f64) -> usize { round_even(x).max(0.0) as usize }
fn has(s: &str, c: char) -> bool { s.contains(c) }
fn zf(f: usize) -> f64 { if f == 0 { 0.0 } else { GH + (f - 1) as f64 * FL } }
/// the height of a line of points at u; at a step, `right` says which side of it
fn on(p: &[V2], u: f64, right: bool) -> f64 {
    let e = if right { 1e-5 } else { -1e-5 };
    for w in p.windows(2) { if w[1][0] - w[0][0] > 1e-6 && w[0][0] <= u + e && u + e <= w[1][0] { return w[0][1] + (w[1][1] - w[0][1]) * (u - w[0][0]) / (w[1][0] - w[0][0]) } }
    p[if u < p[0][0] + 1e-3 { 0 } else { p.len() - 1 }][1]
}
fn circle(x: f64, y: f64, z: f64, r: f64, n: usize, t: f64) -> Vec<V3> { (0..n).map(|i| { let a = 2.0 * PI * i as f64 / n as f64 + t; [x + a.cos() * r, y + a.sin() * r, z] }).collect() }

struct B<'a> { m: &'a mut Mesh, info: Info, ways: Vec<(u8, V2)>, lot: Lot, f: usize, x0: f64, y0: f64, x1: f64, y1: f64, ms: f64, me: f64,
    /// a very big or tall one: its many windows are drawn with less in each
    lean: bool,
    /// how wide a bay is, about: wider on the very largest, which has fewer and larger windows
    bay: f64,
    /// how far behind its own plane a cornice starts (where it stands on piers)
    base: f64 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    for s in ["Green", "Leaf", "Bloom"] { m.soft.push(s.into()) }
    let (w, d) = (lot.w, lot.d);
    // pavement of its own: wide on the south for a dock, tables or shop goods, narrow on the east, a strip behind
    let (s, e) = (cl(d * 0.085, 0.95, 2.05), cl(w * 0.06, 0.65, 1.15));
    let mut b = B { m, info: Info::default(), ways: vec![], lot, f: lot.floors.max(1) as usize, x0: -w / 2.0 + 0.5, y0: -d / 2.0 + s, x1: w / 2.0 - e, y1: d / 2.0 - 0.5, ms: s - 0.15, me: e - 0.12, lean: (w + d) / 1.5 * lot.floors as f64 > 215.0 || w * d > 2100.0, bay: if (w + d) * lot.floors as f64 > 480.0 { 3.75 } else { 2.85 }, base: 0.0 };
    b.m.bx("Pave", -w / 2.0, -d / 2.0, 0.0, w / 2.0, d / 2.0, 0.08, "b");
    match lot.shape { 1 => b.store(), 2 => b.carriage(), _ => b.corner() }
    b.ways.sort_by(|p, q| (p.0, p.1[1]).partial_cmp(&(q.0, q.1[1])).unwrap()); // the main one first, from the south street on
    b.info.doors = b.ways.iter().map(|w| w.1).collect();
    b.info.pave = 0.08;
    b.info.foot = crate::Foot { floors: 1, z: GH, each: FL };
    b.info
}

impl B<'_> {
    /// a chance of the lot itself, number k
    fn luck(&self, k: usize) -> Dice { Dice::at([self.lot.w * 1.37 + k as f64 * 3.1, self.lot.d * 1.71, self.f as f64 * 2.3 + k as f64]) }
    // ------------------------------------------------------------ faces and boxes in a local frame
    #[allow(clippy::too_many_arguments)]
    fn q(&mut self, pl: &Pl, m: &str, u0: f64, u1: f64, v0: f64, v1: f64, h: f64) { if u1 - u0 > 1e-4 && v1 - v0 > 1e-4 { self.poly(pl, m, &[[u0, v0], [u1, v0], [u1, v1], [u0, v1]], h) } }
    fn poly(&mut self, pl: &Pl, m: &str, p: &[V2], h: f64) { let q: Vec<V3> = p.iter().map(|a| pl.p(a[0], a[1], h)).collect(); self.m.poly_uv(m, &q, p, [0.0; 2]) }
    /// a face through four points (u, v, h)
    fn f4(&mut self, pl: &Pl, m: &str, a: V3, b: V3, c: V3, d: V3) { let k = |q: V3| pl.p(q[0], q[1], q[2]); self.m.quad(m, k(a), k(b), k(c), k(d)) }
    fn f3(&mut self, pl: &Pl, m: &str, a: V3, b: V3, c: V3) { let k = |q: V3| pl.p(q[0], q[1], q[2]); self.m.poly(m, &[k(a), k(b), k(c)]) }
    /// a box; `skip`: f front, b back, l r t d (down)
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, pl: &Pl, m: &str, u0: f64, u1: f64, v0: f64, v1: f64, h0: f64, h1: f64, skip: &str) {
        let mut s = [(u1 - u0).abs(), (v1 - v0).abs(), (h1 - h0).abs()];
        s.sort_by(|a, b| a.partial_cmp(b).unwrap());
        if s[1] < THIN[self.m.l as usize] { return }
        let was = self.m.fine;
        self.m.fine = was || (self.m.l == 0 && s[1] < FINE);
        if !has(skip, 'f') { self.q(pl, m, u0, u1, v0, v1, h1) }
        if !has(skip, 'b') { self.f4(pl, m, [u1, v0, h0], [u0, v0, h0], [u0, v1, h0], [u1, v1, h0]) }
        if !has(skip, 'l') { self.f4(pl, m, [u0, v0, h0], [u0, v0, h1], [u0, v1, h1], [u0, v1, h0]) }
        if !has(skip, 'r') { self.f4(pl, m, [u1, v0, h1], [u1, v0, h0], [u1, v1, h0], [u1, v1, h1]) }
        if !has(skip, 't') { self.f4(pl, m, [u0, v1, h1], [u1, v1, h1], [u1, v1, h0], [u0, v1, h0]) }
        if !has(skip, 'd') { self.f4(pl, m, [u0, v0, h0], [u1, v0, h0], [u1, v0, h1], [u0, v0, h1]) }
        self.m.fine = was;
    }
    /// the same, but it stays at every distance: a lid that closes what is under it
    #[allow(clippy::too_many_arguments)]
    fn lid(&mut self, pl: &Pl, m: &str, u0: f64, u1: f64, v0: f64, v1: f64, h0: f64, h1: f64, skip: &str) {
        if self.m.l < 2 { return self.bx(pl, m, u0, u1, v0, v1, h0, h1, skip) }
        self.q(pl, m, u0, u1, v0, v1, h1);
        self.f4(pl, m, [u0, v1, h1], [u1, v1, h1], [u1, v1, h0], [u0, v1, h0]);
        self.f4(pl, m, [u1, v0, h0], [u0, v0, h0], [u0, v1, h0], [u1, v1, h0]);
        self.f4(pl, m, [u0, v0, h0], [u0, v0, h1], [u0, v1, h1], [u0, v1, h0]); self.f4(pl, m, [u1, v0, h1], [u1, v0, h0], [u1, v1, h0], [u1, v1, h1]);
    }
    /// a band that must not vanish from afar: there it is a flat strip where its face was, and its top
    #[allow(clippy::too_many_arguments)]
    fn band(&mut self, pl: &Pl, m: &str, u0: f64, u1: f64, v0: f64, v1: f64, h: f64, skip: &str) {
        if self.m.l < 2 { self.bx(pl, m, u0, u1, v0, v1, 0.0, h, skip) } else { self.q(pl, m, u0, u1, v0, v1, h); if h > 0.3 { self.f4(pl, m, [u0, v1, h], [u1, v1, h], [u1, v1, 0.0], [u0, v1, 0.0]) } }
    }
    /// glass over any outline; the measures keep the game's own floor line and mullions under ours
    fn gl(&mut self, pl: &Pl, m: &str, p: &[V2], h: f64) {
        let (mut a, mut b) = ([f64::MAX; 2], [f64::MIN; 2]);
        for q in p { for k in 0..2 { a[k] = a[k].min(q[k]); b[k] = b[k].max(q[k]) } }
        let k = 1.5 * rnd((b[0] - a[0]) / 0.9).max(1) as f64;
        let uv: Vec<V2> = p.iter().map(|q| [(q[0] - a[0]) / (b[0] - a[0]) * k, 0.8 + 2.7 * (q[1] - a[1]) / (b[1] - a[1])]).collect();
        let q: Vec<V3> = p.iter().map(|a| pl.p(a[0], a[1], h)).collect();
        self.m.poly_uv(m, &q, &uv, [k, zf(self.f) + 6.0]);
    }
    /// A coping on top of a line of points, t thick, from h0 to h1 deep.
    #[allow(clippy::too_many_arguments)]
    fn ribbon(&mut self, pl: &Pl, m: &str, pts: &[V2], t: f64, h0: f64, h1: f64) {
        let n = pts.len();
        let up: Vec<V2> = (0..n).map(|i| {
            let (a, b, c) = (pts[i.saturating_sub(1)], pts[i], pts[(i + 1).min(n - 1)]);
            let mut k: Vec<V2> = vec![];
            for (p, q) in [(a, b), (b, c)] { let l = (q[0] - p[0]).hypot(q[1] - p[1]); if l > 1e-6 { k.push([-(q[1] - p[1]) / l, (q[0] - p[0]) / l]) } }
            if k.len() == 1 { k.push(k[0]) }
            let d = 1.0 + k[0][0] * k[1][0] + k[0][1] * k[1][1];
            [b[0] + (k[0][0] + k[1][0]) / d * t, b[1] + (k[0][1] + k[1][1]) / d * t]
        }).collect();
        let e = |p: V2, h: f64| [p[0], p[1], h];
        for i in 0..n - 1 {
            let (a, b, c, d) = (pts[i], pts[i + 1], up[i + 1], up[i]);
            self.f4(pl, m, e(a, h1), e(b, h1), e(c, h1), e(d, h1));
            self.f4(pl, m, e(d, h1), e(c, h1), e(c, h0), e(d, h0));
            self.f4(pl, m, e(b, h0), e(a, h0), e(d, h0), e(c, h0));
            if self.m.near() { self.f4(pl, m, e(a, h0), e(b, h0), e(b, h1), e(a, h1)) }
        }
        if self.m.l == 2 { return }
        let (a, d, b, c) = (pts[0], up[0], pts[n - 1], up[n - 1]);
        self.f4(pl, m, e(a, h0), e(a, h1), e(d, h1), e(d, h0));
        self.f4(pl, m, e(b, h1), e(b, h0), e(c, h0), e(c, h1));
    }
    // ------------------------------------------------------------ an arched opening
    /// The wall of one bay, with one opening and its thickness. From afar the wall is whole and what fills it lies on it.
    #[allow(clippy::too_many_arguments)]
    fn cell(&mut self, pl: &Pl, tone: &str, u0: f64, u1: f64, z0: f64, z1: f64, o: &Op, deep: f64) {
        if self.m.l == 2 { return }
        let arc = o.arc(0.0, self.segs(o));
        self.q(pl, tone, u0, o.a(), z0, z1, 0.0); self.q(pl, tone, o.b(), u1, z0, z1, 0.0); self.q(pl, tone, o.a(), o.b(), z0, o.zb, 0.0);
        for w in arc.windows(2) {
            let (a, b) = (w[0], w[1]);
            self.poly(pl, tone, &[a, b, [b[0], z1], [a[0], z1]], 0.0);
            self.f4(pl, tone, [a[0], a[1], -deep], [b[0], b[1], -deep], [b[0], b[1], 0.0], [a[0], a[1], 0.0]);
        }
        let (a, b, z, t) = (o.a(), o.b(), o.zb, o.zs);
        self.f4(pl, tone, [a, z, 0.0], [a, z, -deep], [a, t, -deep], [a, t, 0.0]);
        self.f4(pl, tone, [b, z, -deep], [b, z, 0.0], [b, t, 0.0], [b, t, -deep]);
        if z > z0 + 1e-3 { self.f4(pl, tone, [a, z, 0.0], [b, z, 0.0], [b, z, -deep], [a, z, -deep]) }
    }
    /// how many straight pieces an arch is drawn in: the carriage arch has more
    fn segs(&self, o: &Op) -> usize { let k = if o.r > 1.25 && o.zb < 1.0 { 2 } else { 1 }; self.m.pick(if self.lean { 4 } else { 6 } * k, if self.lean { 3 } else { 4 } * k, 3) }
    /// The pale stone arch with its keystone, `by` wide.
    fn arch(&mut self, pl: &Pl, o: &Op, by: f64, key: bool) {
        let (n, h, edge) = (self.segs(o), 0.07, self.m.near() && !self.lean);
        let (i, e) = (o.arc(0.0, n), o.arc(by + if edge { 0.0 } else { 0.04 }, n));
        for k in 0..n {
            self.poly(pl, "Ring", &[i[k], e[k], e[k + 1], i[k + 1]].iter().rev().copied().collect::<Vec<_>>(), h);
            if edge { let (a, b) = (e[k], e[k + 1]); self.f4(pl, "Ring", [a[0], a[1], h], [b[0], b[1], h], [b[0], b[1], 0.0], [a[0], a[1], 0.0]) }
        }
        if edge {
            // its feet, and the thickness over the opening
            for (a, b) in [(i[0], e[0]), (e[n], i[n])] { let (p, q) = if a[0] < b[0] { (a, b) } else { (b, a) }; self.f4(pl, "Ring", [p[0], p[1], 0.0], [q[0], q[1], 0.0], [q[0], q[1], h], [p[0], p[1], h]) }
        }
        if self.m.near() {
            if key { self.bx(pl, "Ring", o.c - 0.15, o.c + 0.15, o.top() - 0.03, o.top() + by + 0.12, 0.0, 0.15, "b") }
        }
    }
    /// Frame, transom and mullions over a sheet of glass.
    fn sash(&mut self, pl: &Pl, o: &Op, h: f64, n: usize, bars: usize) {
        let h = if self.m.l == 2 { 0.10 } else { h };
        self.gl(pl, "Glass", &o.ring(0.0, self.segs(o)), h);
        if self.m.l == 2 { return }
        let (a, b, t) = (o.a(), o.b(), if self.m.near() { 0.09 } else { 0.13 });
        let up = |u: f64| { let arc = o.arc(0.0, 12); on(&arc, u, true) };
        if !self.m.near() || self.lean { self.q(pl, "Frame", a, b, o.zs - t / 2.0, o.zs + t / 2.0, h + 0.05); for i in 1..n { let u = a + (b - a) * i as f64 / n as f64; self.q(pl, "Frame", u - t / 2.0, u + t / 2.0, o.zb, up(u), h + 0.04) } return }
        for i in 1..n { let u = a + (b - a) * i as f64 / n as f64; self.bx(pl, "Frame", u - t / 2.0, u + t / 2.0, o.zb, up(u), h, h + 0.09, "btd") }
        for i in 1..=bars { let z = o.zb + (o.zs - o.zb) * i as f64 / bars as f64; self.bx(pl, "Frame", a, b, z - t / 2.0, z + t / 2.0, h, h + 0.08, "blr") }
        for (u, v) in [(a, a + t), (b - t, b)] { self.q(pl, "Frame", u, v, o.zb, o.zs, h + 0.09) }
        self.q(pl, "Frame", a, b, o.zb, o.zb + t, h + 0.095);
        let (i, e) = (o.arc(-t, 6), o.arc(0.0, 6));
        for k in 0..6 { self.poly(pl, "Frame", &[i[k + 1], e[k + 1], e[k], i[k]].iter().rev().copied().collect::<Vec<_>>(), h + 0.09) }
    }
    /// Two iron shutters folded back flat on the wall: each is half the opening, so its tall side stands away from it.
    fn shutters(&mut self, pl: &Pl, o: &Op, dice: &mut Dice) {
        let n = self.m.pick(4, 2, 1);
        let gone = dice.f();
        for s in [-1.0, 1.0] {
            if self.m.near() && gone > 0.955 && s > 0.0 { continue }
            let (h0, h1, r) = (0.09, 0.17, o.r);
            let x = |t: f64| o.c + s * (r + 0.05 + t); // t from the hinge
            let head: Vec<V2> = (0..=n).map(|i| { let t = 1.0 - (PI / 2.0 * (1.0 - i as f64 / n as f64)).sin(); let t = if n == 1 { i as f64 } else { t }; [x(t * r), o.zs - 0.02 + (r * r - (r - t * r) * (r - t * r)).max(0.0).sqrt()] }).collect();
            let mut p = vec![[x(r), o.zb], [x(0.0), o.zb]];
            p.extend(head.iter().copied());
            if s > 0.0 { p.reverse() }
            self.poly(pl, "Accent", &p, h1);
            if !self.m.near() || self.lean { continue }
            for w in head.windows(2) { let (a, b) = if s < 0.0 { (w[1], w[0]) } else { (w[0], w[1]) }; self.f4(pl, "Accent", [a[0], a[1], h1], [b[0], b[1], h1], [b[0], b[1], h0], [a[0], a[1], h0]) }
            let (e, top) = (x(r), o.zs + r - 0.02);
            if s < 0.0 { self.f4(pl, "Accent", [e, o.zb, h0], [e, o.zb, h1], [e, top, h1], [e, top, h0]) } else { self.f4(pl, "Accent", [e, o.zb, h1], [e, o.zb, h0], [e, top, h0], [e, top, h1]) }
            let (a, b) = (x(0.0).min(x(r)), x(0.0).max(x(r)));
            self.f4(pl, "Accent", [a, o.zb, h0], [b, o.zb, h0], [b, o.zb, h1], [a, o.zb, h1]);
            if self.lean { continue }
            let was = std::mem::replace(&mut self.m.fine, true);
            for z in [o.zb + 0.28, (o.zb + o.zs) / 2.0, o.zs - 0.06] { self.q(pl, "AccentB", a + 0.02, b - 0.02, z - 0.035, z + 0.035, h1 + 0.015) }
            self.m.fine = was;
        }
    }
    /// The opening shut: two iron leaves in it, with their straps.
    fn shut(&mut self, pl: &Pl, o: &Op, h: f64, mat: &str) {
        let h = if self.m.l == 2 { 0.09 } else { h };
        self.poly(pl, mat, &o.ring(0.0, self.segs(o)), h);
        if !self.m.near() || self.bay > 3.0 && o.zb > zf(2) { return } // (high up on the very largest, and in the yards, plain leaves)
        self.bx(pl, "AccentB", o.c - 0.035, o.c + 0.035, o.zb, o.top(), h, h + 0.05, "btd");
        for t in [0.12, 0.55, 0.94] { let z = o.zb + (o.zs - o.zb) * t; self.bx(pl, "AccentB", o.a(), o.b(), z - 0.05, z + 0.05, h, h + 0.04, "blr") }
    }
    /// An arch of dark brick, flush with the wall: the quiet one, for the middle floors and the backs.
    fn arch_brick(&mut self, pl: &Pl, o: &Op) {
        if !self.m.near() { return }
        let n = if self.lean && o.r < 1.25 { 3 } else { self.segs(o) };
        let (i, e) = (o.arc(0.0, n), o.arc(0.27, n));
        for k in 0..n { self.poly(pl, "Corbel", &[i[k + 1], e[k + 1], e[k], i[k]], 0.025) }
    }
    /// The top floor of a wall with great piers: they join in one broad stone arch over each bay, a wide window inside it.
    fn crown(&mut self, s: &Side, i: usize, z0: f64, z1: f64) {
        let (pl, c, u0, u1) = (s.pl, s.mid(i), s.u(i), s.u(i + 1));
        let big = s.great(z0);
        let big = Op { c, ..big };
        let o = Op { c, r: big.r - 0.34, zb: z0 + 0.74, zs: big.zs, rise: big.rise - 0.3 };
        if self.m.l == 2 {
            self.gl(&pl, "Glass", &[[o.a(), o.zb], [o.b(), o.zb], [o.b(), o.zs + 0.7 * o.rise], [o.a(), o.zs + 0.7 * o.rise]], 0.10);
            self.q(&pl, "Ring", c - big.r * 0.8, c + big.r * 0.8, big.top() - 0.1, big.top() + 0.24, 0.12);
            return;
        }
        let flat = self.bay > 3.0 && !self.m.near();
        let deep = if flat { self.q(&pl, s.tone, u0, u1, z0, z1, 0.0); -0.03 / 0.72 } else { self.cell(&pl, s.tone, u0, u1, z0, z1, &o, DEEP); DEEP };
        self.sash(&pl, &o, -deep * 0.72, if o.r > 0.85 { 3 } else { 2 }, 1);
        if self.m.near() { self.bx(&pl, "Trim", o.a() - 0.12, o.b() + 0.12, o.zb - 0.17, o.zb, 0.0, 0.13, "b") } else { self.q(&pl, "Trim", o.a() - 0.12, o.b() + 0.12, o.zb - 0.17, o.zb, 0.13) }
        if s.load.contains(&i) { self.band(&pl, "Trim", c - s.wide * 0.62 - 0.36, c + s.wide * 0.62 + 0.36, z0 - 0.14, z0 + 0.1, 0.42, "b") }
        // the wall over the arch, flush with the piers
        let f = pl.to(0.0, 0.0, PIER);
        let arc = big.arc(0.0, self.segs(&o));
        self.q(&f, "WallC", u0, big.a(), big.zs, z1, 0.0); self.q(&f, "WallC", big.b(), u1, big.zs, z1, 0.0);
        for w in arc.windows(2) { let (a, b) = (w[0], w[1]); self.poly(&f, "WallC", &[a, b, [b[0], z1], [a[0], z1]], 0.0); self.f4(&f, "WallC", [a[0], a[1], -PIER], [b[0], b[1], -PIER], [b[0], b[1], 0.0], [a[0], a[1], 0.0]) }
        self.arch(&f, &big, 0.24, true);
    }
    /// a window with its sill, arch and shutters
    #[allow(clippy::too_many_arguments)]
    fn window(&mut self, s: &Side, i: usize, z0: f64, z1: f64, dice: &mut Dice) {
        let (pl, r) = (s.pl, s.wide / 2.0);
        let o = Op::round(s.mid(i), r, z0 + 0.74, z0 + 2.80);
        // the very largest: high up, and from the middle distance, the window lies on the wall with no thickness of its own
        let flat = self.m.mid() && self.bay > 3.0 && (!self.m.near() || z0 > zf(2) + 0.1);
        let deep = if flat { self.q(&pl, s.tone, s.u(i), s.u(i + 1), z0, z1, 0.0); -0.03 / 0.72 } else { self.cell(&pl, s.tone, s.u(i), s.u(i + 1), z0, z1, &o, DEEP); DEEP };
        let back = s.face == Face::Back || s.bare;
        // pale stone only where it counts: the top floor (and the corner tower); between it and the ground floor, brick
        let stone = s.bare || !back && (z1 - zf(s.f1)).abs() < 1e-3;
        let shut = dice.f() < if s.bare { 0.0 } else if back { 0.5 } else { 0.06 };
        if self.m.l == 2 {
            if !back { self.q(&pl, "FarSh", o.c - 2.0 * r, o.c + 2.0 * r, o.zb, o.zs + 0.55 * r, 0.05) }
            if stone { self.q(&pl, "Ring", o.a() - 0.12, o.b() + 0.12, o.zs + 0.5 * r, o.top() + RING * if back { 1.25 } else { 1.0 }, 0.06) }
            let p = [[o.a(), o.zb], [o.b(), o.zb], [o.b(), o.zs + 0.66 * r], [o.a(), o.zs + 0.66 * r]];
            if shut { self.poly(&pl, "Accent", &p, 0.10) } else { self.gl(&pl, "Glass", &p, 0.10) }
            return;
        }
        if shut { self.shut(&pl, &o, if flat { 0.03 } else { -DEEP * 0.55 }, "Accent") } else { self.sash(&pl, &o, -deep * 0.72, 2, 2) }
        if stone { self.arch(&pl, &o, RING, !back && !flat) } else { self.arch_brick(&pl, &o) }
        let sill = if stone { "Trim" } else { "Corbel" };
        if self.m.near() { self.bx(&pl, sill, o.a() - 0.12, o.b() + 0.12, o.zb - 0.17, o.zb, 0.0, 0.13, if self.lean { "blr" } else { "b" }) } else { let (a, b, z) = (o.a() - 0.12, o.b() + 0.12, o.zb); self.q(&pl, sill, a, b, z - 0.17, z, 0.13); self.f4(&pl, sill, [a, z, 0.13], [b, z, 0.13], [b, z, 0.0], [a, z, 0.0]) }
        if !back && !shut { self.shutters(&pl, &o, dice) }
    }
    /// One storey of a stack of loading doors, between two flat piers of the wall itself that run up the whole of it.
    #[allow(clippy::too_many_arguments)]
    fn loading(&mut self, s: &Side, i: usize, z0: f64, z1: f64, dice: &mut Dice) {
        let pl = s.pl;
        let r = s.wide * 0.62;
        let o = Op { c: s.mid(i), r, zb: z0 + 0.1, zs: z0 + 2.5, rise: 0.24 };
        self.cell(&pl, s.tone, s.u(i), s.u(i + 1), z0, z1, &o, DEEP);
        for u in [o.a() - 0.3, o.b()] { if self.m.near() { self.bx(&pl, s.tone, u, u + 0.3, z0, z1, 0.0, 0.10, "btd") } else { self.q(&pl, s.tone, u, u + 0.3, z0, z1, 0.10) } }
        self.doors(&pl, &o, dice.f() < 0.3);
        if self.m.near() { self.bx(&pl, "Trim", o.a(), o.b(), o.zs + 0.3, o.zs + 0.62, 0.0, 0.10, "blr"); self.bx(&pl, "Trim", o.a() - 0.36, o.b() + 0.36, z0 - 0.14, z0 + 0.1, 0.0, 0.42, "b") }
        else { self.q(&pl, "Trim", o.a(), o.b(), o.zs + 0.3, o.zs + 0.62, 0.10); self.band(&pl, "Trim", o.a() - 0.36, o.b() + 0.36, z0 - 0.14, z0 + 0.1, 0.42, "bdlr") }
    }
    /// a pair of boarded doors, or a window where they stand open
    fn doors(&mut self, pl: &Pl, o: &Op, open: bool) {
        let h = if self.m.l == 2 { 0.10 } else { -0.3 };
        let n = self.m.pick(4, 2, 1);
        if open { self.gl(pl, "Glass", &o.ring(0.0, n), h) } else { self.poly(pl, "Accent", &o.ring(0.0, n), h) }
        if !self.m.near() || self.lean && o.zb > zf(3) { if open && self.m.mid() { self.q(pl, "Accent", o.a(), o.b(), o.zb, o.zb + 0.85, h + 0.06); self.q(pl, "Accent", o.c - 0.07, o.c + 0.07, o.zb, o.zs, h + 0.05) } return }
        for s in [-1.0, 1.0] {
            let (a, b) = { let (p, q) = (o.c + s * 0.02, o.c + s * (o.r - 0.01)); (p.min(q), p.max(q)) };
            for (u, v) in [(a, a + 0.12), (b - 0.12, b)] { self.bx(pl, "Accent", u, v, o.zb, o.zs, h, h + 0.07, "bd") }
            for z in [o.zb, o.zb + 0.8, o.zs - 0.14] { self.bx(pl, "Accent", a + 0.12, b - 0.12, z, z + 0.14, h, h + 0.06, "blr") }
            if open { self.q(pl, "Accent", a, b, o.zb, o.zb + 0.8, h + 0.03) }
            else if !self.lean { let was = std::mem::replace(&mut self.m.fine, true); self.f4(pl, "AccentB", [a + 0.12, o.zb + 0.94, h + 0.02], [a + 0.24, o.zb + 0.94, h + 0.02], [b - 0.12, o.zs - 0.14, h + 0.02], [b - 0.24, o.zs - 0.14, h + 0.02]); self.m.fine = was }
        }
    }
    // ------------------------------------------------------------ a whole wall
    fn side(&mut self, s: &Side) {
        let (pl, za, zb) = (s.pl, zf(s.f0), zf(s.f1));
        if self.m.l == 2 { self.q(&pl, s.tone, 0.0, s.l, za, zb, 0.0) } else { self.q(&pl, s.tone, 0.0, s.c0, za, zb, 0.0); self.q(&pl, s.tone, s.l - s.c1, s.l, za, zb, 0.0) }
        for i in 0..s.n {
            for f in s.f0..s.f1 {
                let mut dice = Dice::at(pl.p(s.mid(i), zf(f), 0.0));
                if f == 0 { self.street_bay(s, i, &mut dice) }
                else if s.tall && f + 1 == s.f1 { self.crown(s, i, zf(f), zf(f + 1)) }
                else if s.load.contains(&i) { self.loading(s, i, zf(f), zf(f + 1), &mut dice) }
                else { self.window(s, i, zf(f), zf(f + 1), &mut dice) }
            }
        }
        if self.m.l == 2 && s.f0 == 0 && s.g.iter().any(|g| !matches!(g, G::Win)) { self.q(&pl, "Trim", 0.0, s.l, 0.08, 0.7, 0.08) } // (doors and shop windows lie over it)
        if s.f0 == 0 && s.f1 > 1 { self.band(&pl, "Trim", -0.16, s.l + 0.16, GH - 0.30, GH, 0.16, "bd") } // (it meets the next wall's at the corner)
        // a course of stone under the top floor, on the line of the loading doors' sills
        let belt = !s.tall && !s.bare && s.face != Face::Back && s.f1 > 2 && s.f0 + 1 < s.f1;
        if belt { let z = zf(s.f1 - 1); self.band(&pl, "Trim", -0.12, s.l + 0.12, z - 0.14, z + 0.1, 0.12, "bd") }
        if self.m.near() && s.face != Face::Back { // the iron stars of the tie rods, at every other floor and pier
            for f in s.f0.max(1) + 1..s.f1 - usize::from(belt || s.tall) { for i in 1..s.n { if (i + f) % if self.lean { 4 } else { 2 } == 0 && !s.load.contains(&i) && !s.load.contains(&(i - 1)) { self.star(&pl, s.u(i), zf(f) + 0.12) } } }
        }
    }
    fn star(&mut self, pl: &Pl, u: f64, v: f64) {
        for i in 0..5 {
            let at = |k: f64, r: f64| { let a = PI / 2.0 + k * PI / 5.0; [u + a.cos() * r, v + a.sin() * r, 0.03] };
            let (t, k) = ([u, v, 0.10], 2.0 * i as f64);
            self.f3(pl, "Metal", at(k - 1.0, 0.12), at(k, 0.30), t); self.f3(pl, "Metal", at(k, 0.30), at(k + 1.0, 0.12), t);
        }
    }
    /// The corbelled brick cornice: a row of brackets, a course of brick, a course of stone; its top is where a roof starts.
    /// `ends`: how far it runs on round a corner at each end. `kerb`: it stands up before the gutter of a pitched roof.
    #[allow(clippy::too_many_arguments)]
    fn cornice(&mut self, pl: &Pl, u0: f64, u1: f64, z: f64, tone: &str, ends: [bool; 2], kerb: bool) {
        let g = self.base;
        let e = |i: usize, o: f64| if ends[i] { o } else { 0.0 };
        let (a, b, top) = (u0 - e(0, EAVE), u1 + e(1, EAVE), z + if kerb { LIP } else { 0.0 });
        if self.m.l == 2 {
            self.q(pl, "Trim", a, b, z - 0.42, top, EAVE);
            self.f4(pl, "Trim", [a, top, EAVE], [b, top, EAVE], [b, top, g], [a, top, g]); self.f4(pl, tone, [a, z - 0.42, g], [b, z - 0.42, g], [b, z - 0.42, EAVE], [a, z - 0.42, EAVE]);
            self.f4(pl, "Trim", [a, z - 0.42, g], [a, z - 0.42, EAVE], [a, top, EAVE], [a, top, g]); self.f4(pl, "Trim", [b, z - 0.42, EAVE], [b, z - 0.42, g], [b, top, g], [b, top, EAVE]);
            return;
        }
        if kerb { self.bx(pl, "Trim", a, b, z, top, EAVE - 0.28, EAVE, "d") }
        self.bx(pl, "Trim", a, b, z - 0.24, z, g, EAVE, "b");
        self.bx(pl, tone, u0 - e(0, 0.28), u1 + e(1, 0.28), z - 0.44, z - 0.24, g, 0.28, "bt");
        if self.m.near() {
            let n = rnd((u1 - u0) / if self.lean { 0.95 } else { 0.62 }).max(2);
            for i in 0..n { let u = u0 + (u1 - u0) * (i as f64 + 0.5) / n as f64; self.bx(pl, tone, u - 0.15, u + 0.15, z - 0.74, z - 0.44, 0.0, 0.2, "bt") }
        } else { self.q(pl, "Corbel", u0, u1, z - 0.74, z - 0.44, 0.1) }
    }
    // ------------------------------------------------------------ the ground floor
    fn street_bay(&mut self, s: &Side, i: usize, dice: &mut Dice) {
        let (pl, u0, u1, c, bay) = (s.pl, s.u(i), s.u(i + 1), s.mid(i), s.bay());
        let what = s.g.get(i).copied().unwrap_or(G::Win);
        let back = s.face == Face::Back || s.bare;
        let r = cl(bay * 0.34, 0.42, 1.2);
        let crown = if matches!(what, G::Shop(_) | G::Bistro | G::Door | G::Arcade) { 3.3 } else { 3.52 }; // (a name board goes over a shop)
        let o = match what {
            G::Win => Op::round(c, s.wide / 2.0, 1.15, 3.2),
            G::Dock => Op::round(c, r, DOCK, crown),
            _ => Op::round(c, r, 0.08, crown),
        };
        self.cell(&pl, s.tone, u0, u1, 0.0, GH, &o, if what == G::Arcade { 0.6 } else { DEEP });
        self.arch(&pl, &o, RING, true);
        if self.m.l == 2 { let p = [[o.a() - 0.12, o.zs + o.r * 0.6], [o.b() + 0.12, o.zs + o.r * 0.6], [o.b() + 0.12, o.top() + RING * 0.7], [o.a() - 0.12, o.top() + RING * 0.7]]; self.poly(&pl, "Ring", &p, 0.05) }
        // a stone foot on both sides of the opening
        if self.m.mid() && (s.face != Face::Back || self.m.near()) { for (a, b) in [(u0, o.a()), (o.b(), u1)] { if o.zb < 1.0 { if self.m.near() { self.bx(&pl, "Trim", a, b, 0.08, 0.7, 0.0, 0.08, "bd") } else { self.q(&pl, "Trim", a, b, 0.08, 0.7, 0.08) } } } }
        match what {
            G::Win => {
                self.sash(&pl, &o, -DEEP * 0.72, 2, 2);
                self.bx(&pl, "Trim", o.a() - 0.12, o.b() + 0.12, o.zb - 0.2, o.zb, 0.0, 0.16, "b");
                if !back { self.shutters(&pl, &o, dice) }
            }
            G::Dock | G::Gate => {
                let open = dice.f() < 0.4;
                if open { self.dark(&pl, &o, 1.6) } else { self.shut(&pl, &o, -0.3, "Accent") }
            }
            G::Door => self.front_door(&pl, &o),
            G::Shop(door) => self.shop(&pl, &o, door),
            G::Bistro => self.shop(&pl, &o, false),
            G::Arcade => if !self.m.near() { self.poly(&pl, "Shade", &o.ring(0.0, self.segs(&o)), if self.m.l == 2 { 0.09 } else { -0.6 }) }, // (its room: `arcade`)
        }
    }
    /// An open doorway: a dim room behind it with its floor, and something stacked in it.
    fn dark(&mut self, pl: &Pl, o: &Op, deep: f64) {
        if !self.m.near() { self.poly(pl, "Shade", &o.ring(0.0, self.segs(o)), if self.m.l == 2 { 0.09 } else { -DEEP }); return }
        let (a, b, z, t) = (o.a(), o.b(), o.zb, o.top());
        self.q(pl, "Shade", a, b, z, t, -deep);
        self.f4(pl, "Wood", [a, z, -DEEP], [b, z, -DEEP], [b, z, -deep], [a, z, -deep]);
        self.f4(pl, "Shade", [a, z, -DEEP], [a, z, -deep], [a, t, -deep], [a, t, -DEEP]); self.f4(pl, "Shade", [b, z, -deep], [b, z, -DEEP], [b, t, -DEEP], [b, t, -deep]);
        self.f4(pl, "Shade", [a, t, -deep], [b, t, -deep], [b, t, -DEEP], [a, t, -DEEP]);
        self.bx(pl, "Wood", a + 0.1, a + 0.85, z, z + 0.7, -deep + 0.05, -deep + 0.7, "bd"); self.bx(pl, "Wood", a + 0.2, a + 0.75, z + 0.7, z + 1.25, -deep + 0.1, -deep + 0.6, "bd");
    }
    /// The way in: panelled doors under a fanlight, a step, two lamps.
    fn front_door(&mut self, pl: &Pl, o: &Op) {
        let h = if self.m.l == 2 { 0.09 } else { -DEEP * 0.8 };
        let zt = o.zs.min(2.55);
        self.gl(pl, "Shop", &o.ring(0.0, self.segs(o)), h);
        let p = pl.p(o.c, 0.0, 0.0);
        self.ways.push((0, [p[0], p[1]]));
        self.q(pl, "Accent", o.a() + 0.1, o.b() - 0.1, o.zb, zt - 0.1, h + 0.05);
        if !self.m.near() { return }
        self.bx(pl, "Accent", o.a(), o.b(), zt - 0.12, zt + 0.08, h, h + 0.16, "blr");
        for s in [-1.0, 1.0] {
            let (a, b) = { let (p, q) = (o.c + s * 0.02, o.c + s * (o.r - 0.02)); (p.min(q), p.max(q)) };
            for (u, v) in [(a, a + 0.14), (b - 0.14, b)] { self.bx(pl, "Accent", u, v, o.zb, zt - 0.12, h, h + 0.13, "bd") }
            for (y0, y1) in [(o.zb, o.zb + 0.3), (1.0, 1.14), (zt - 0.28, zt - 0.12)] { self.bx(pl, "Accent", a + 0.14, b - 0.14, y0, y1, h, h + 0.12, "blr") }
            self.gl(pl, "Shop", &[[a + 0.14, 1.14], [b - 0.14, 1.14], [b - 0.14, zt - 0.28], [a + 0.14, zt - 0.28]], h + 0.07);
            self.bx(pl, "Ring", o.c + s * 0.1 - 0.025, o.c + s * 0.1 + 0.025, 0.95, 1.35, h + 0.13, h + 0.18, "b");
            self.lamp(pl, o.c + s * (o.r + RING + 0.12), 2.35);
        }
        self.bx(pl, "Trim", o.a() - 0.25, o.b() + 0.25, 0.08, 0.16, -DEEP, 0.4, "bd");
    }
    /// a lantern on a bracket
    fn lamp(&mut self, pl: &Pl, u: f64, z: f64) {
        self.bx(pl, "Metal", u - 0.03, u + 0.03, z + 0.42, z + 0.48, 0.0, 0.3, "b");
        self.bx(pl, "Glow", u - 0.1, u + 0.1, z, z + 0.32, 0.12, 0.32, ""); self.bx(pl, "Metal", u - 0.13, u + 0.13, z + 0.32, z + 0.42, 0.09, 0.35, "");
    }
    /// an arch glazed as a shop window on a coloured stall riser
    fn shop(&mut self, pl: &Pl, o: &Op, door: bool) {
        let h = if self.m.l == 2 { 0.09 } else { -DEEP * 0.75 };
        self.gl(pl, "Shop", &o.ring(0.0, self.segs(o)), h);
        let (a, b, zt) = (o.a(), o.b(), o.zs);
        if door { let p = pl.p(o.c, 0.0, 0.0); self.ways.push((1, [p[0], p[1]])) }
        if !self.m.near() { if self.m.mid() { self.q(pl, "Accent", a, b, o.zb, 0.6, h + 0.06); self.q(pl, "Accent", a, b, zt - 0.08, zt + 0.08, h + 0.06) } return }
        let dw = 0.52;
        let sp = if door { vec![(a, o.c - dw), (o.c + dw, b)] } else { vec![(a, b)] };
        for (p, q) in sp { if q - p > 0.1 { self.bx(pl, "Accent", p, q, o.zb, 0.6, h, h + 0.14, "bd") } }
        self.bx(pl, "Accent", a, b, zt - 0.08, zt + 0.08, h, h + 0.14, "blr");
        for u in if door { vec![o.c - dw, o.c + dw] } else { vec![o.c - o.r / 3.0, o.c + o.r / 3.0] } { self.bx(pl, "Accent", u - 0.05, u + 0.05, o.zb, zt, h, h + 0.12, "btd") }
        if door {
            for (y0, y1) in [(o.zb, o.zb + 0.35), (zt - 0.2, zt)] { self.bx(pl, "Accent", o.c - dw, o.c + dw, y0, y1, h, h + 0.1, "blr") }
            self.bx(pl, "Ring", o.c + 0.3, o.c + 0.35, 0.95, 1.4, h, h + 0.16, "b");
        }
        for (u, v) in [(a, a + 0.1), (b - 0.1, b)] { self.bx(pl, "Accent", u, v, o.zb, zt, h, h + 0.12, "bd") }
        self.bx(pl, "Accent", o.c - 0.04, o.c + 0.04, zt, o.top(), h, h + 0.1, "btd");
    }
    /// What stands before a street wall, `m` metres deep: docks under a canopy, awnings and boards, cafe tables.
    fn before(&mut self, s: &Side, m: f64) {
        let (pl, bay) = (s.pl, s.bay());
        let mut i = 0;
        while i < s.g.len() {
            let mut j = i;
            while j < s.g.len() && s.g[j] == s.g[i] { j += 1 }
            match s.g[i] { G::Dock => self.dock(s, i, j, m), G::Arcade => self.arcade(s, i, j, m), _ => {} }
            i = j;
        }
        let r = cl(bay * 0.34, 0.6, 1.2);
        for (i, g) in s.g.iter().enumerate() {
            let c = s.mid(i);
            match g {
                G::Shop(_) => { self.awning(&pl, c - r - 0.25, c + r + 0.25, 3.3 - r + 0.12, cl(m + 0.5, 1.0, 1.3)); self.board(&pl, c, 3.97, bay - 0.36, 0.44, 0.12, true) }
                G::Bistro if m > 0.55 => self.hedge(&pl, c - r, c + r, 0.12, 0.12 + (m - 0.2).min(0.5), 0.08, 0.85),
                G::Door if m > 0.55 => { self.board(&pl, c, 3.97, (bay - 0.36).min(2.4), 0.44, 0.12, false); for k in [-1.0, 1.0] { let p = pl.p(c + k * (r + 0.12), 0.0, 0.42); self.pot(p[0], p[1], 0.08, 1.6) } }
                G::Door => self.board(&pl, c, 3.97, (bay - 0.36).min(2.4), 0.44, 0.12, false),
                _ => {}
            }
        }
    }
    /// A blank board in an iron frame; the game writes a name on it.
    #[allow(clippy::too_many_arguments)]
    fn board(&mut self, pl: &Pl, c: f64, z: f64, w: f64, h: f64, out: f64, lamps: bool) {
        let (a, b, z0, z1) = (c - w / 2.0, c + w / 2.0, z - h / 2.0, z + h / 2.0);
        self.bx(pl, "Accent", a - 0.07, b + 0.07, z0 - 0.06, z1 + 0.06, 0.0, out - 0.02, "b");
        self.q(pl, "Sign", a, b, z0, z1, out);
        if w >= 1.6 && h >= 0.35 { let p = pl.p(c, z, out); self.info.boards.push(Board { x: p[0], y: p[1], z, face: pl.z[1].atan2(pl.z[0]), w, h }) }
        if lamps && self.m.near() { for u in [c - w * 0.28, c + w * 0.28] { self.bx(pl, "Metal", u - 0.02, u + 0.02, z1 + 0.1, z1 + 0.14, 0.0, 0.42, "b"); self.bx(pl, "Metal", u - 0.09, u + 0.09, z1, z1 + 0.12, 0.34, 0.52, "") } }
    }
    fn awning(&mut self, pl: &Pl, a: f64, b: f64, z: f64, out: f64) {
        let (zl, n) = (z - 0.62 * out, if self.m.near() { 2 * rnd((b - a) / 0.8) + 1 } else { 1 });
        for i in 0..n {
            let m = if n == 1 { "AwnM" } else if i % 2 == 0 { "Awning" } else { "Cloth" };
            let (u, v) = (a + (b - a) * i as f64 / n as f64, a + (b - a) * (i + 1) as f64 / n as f64);
            self.f4(pl, m, [u, zl, out], [v, zl, out], [v, z, 0.10], [u, z, 0.10]);
            self.q(pl, m, u, v, zl - 0.24, zl, out);
            if self.m.near() { self.f4(pl, m, [u, z - 0.04, 0.10], [v, z - 0.04, 0.10], [v, zl - 0.04, out - 0.02], [u, zl - 0.04, out - 0.02]); self.f4(pl, m, [v, zl - 0.24, out - 0.02], [u, zl - 0.24, out - 0.02], [u, zl, out - 0.02], [v, zl, out - 0.02]) }
        }
        if self.m.l == 2 { return }
        for u in [a, b] { let (p, q, t) = ([u, z, 0.10], [u, zl, out], [u, zl, 0.10]); self.f3(pl, "Awning", p, t, q); self.f3(pl, "Awning", p, q, t) }
    }
    /// The loading dock before bays i to j: a stone platform with steps, posts, a sloping metal canopy, goods waiting on it.
    fn dock(&mut self, s: &Side, i: usize, j: usize, m: f64) {
        let pl = s.pl;
        let (u0, u1, out) = (s.u(i) + if i == 0 { -0.1 } else { 0.1 }, s.u(j) - 0.35, cl(m, 0.7, 1.75));
        self.bx(&pl, "Pave", u0, u1, DOCK - 0.2, DOCK, 0.0, out, "bd");
        self.bx(&pl, "WallB", u0, u1, 0.08, DOCK - 0.2, 0.0, out - 0.08, "btd");
        if self.m.near() {
            for k in 0..3 { let t = 0.27 * k as f64; self.bx(&pl, "Pave", u1 + t, u1 + t + 0.27, 0.08, DOCK - 0.21 * (k + 1) as f64, 0.0, out * 0.8, "bdl") }
            let n = rnd((u1 - u0) / 1.5).max(2);
            for k in 0..n { let u = u0 + (u1 - u0) * (k as f64 + 0.5) / n as f64; self.bx(&pl, "Wood", u - 0.12, u + 0.12, 0.2, DOCK - 0.05, out - 0.08, out + 0.06, "b") }
        }
        // the canopy, on posts that stand on the bays' own lines
        let (e, za, zb) = (cl(m + 0.35, 1.2, 2.2), 4.28, 3.86);
        let (a, b) = (u0 + 0.05, s.u(j) - 0.15);
        self.f4(&pl, "Roof", [a, zb, e], [b, zb, e], [b, za, 0.0], [a, za, 0.0]);
        self.q(&pl, "Accent", a, b, zb - 0.22, zb, e);
        self.f4(&pl, "Accent", [a, za, 0.0], [a, zb - 0.22, 0.0], [a, zb - 0.22, e], [a, zb, e]); self.f4(&pl, "Accent", [b, za, 0.0], [b, zb, e], [b, zb - 0.22, e], [b, zb - 0.22, 0.0]);
        if self.m.near() {
            self.f4(&pl, "Wood", [a, zb - 0.1, 0.0], [b, zb - 0.1, 0.0], [b, zb - 0.1, e], [a, zb - 0.1, e]); self.f4(&pl, "Accent", [b, zb - 0.22, e - 0.05], [a, zb - 0.22, e - 0.05], [a, zb - 0.1, e - 0.05], [b, zb - 0.1, e - 0.05]);
            let n = rnd((b - a) / 0.8);
            let t = Pl::new(pl.p(0.0, zb, e), pl.x, sub(pl.p(0.0, za, 0.0), pl.p(0.0, zb, e)));
            for k in 0..=n { let u = (a + (b - a) * k as f64 / n as f64).clamp(a + 0.05, b - 0.05); self.bx(&t, "RoofB", u - 0.04, u + 0.04, 0.0, e.hypot(za - zb), 0.0, 0.05, "btd") }
        }
        for k in i..=j { let u = s.u(k).clamp(a + 0.08, b - 0.08); let u = if k == j { u1 - 0.12 } else { u }; let o = out - 0.18; self.bx(&pl, "Metal", u - 0.06, u + 0.06, DOCK, zb - 0.1, o - 0.06, o + 0.06, "td"); if self.m.near() { for q in [-1.0, 1.0] { self.f4(&pl, "Metal", [u, 3.1, o + 0.04 * q], [u, 3.1, o - 0.04 * q], [u + 0.55 * q, zb - 0.12, o - 0.04 * q], [u + 0.55 * q, zb - 0.12, o + 0.04 * q]) } } }
        let c = (a + b) / 2.0;
        let w = (b - a - 0.6).min(3.4);
        let f = pl.to(0.0, 0.0, e - 0.32); // the name stands on its edge
        self.board(&f, c, zb + 0.42, w, 0.5, 0.12, false);
        self.f4(&f, "Accent", [c + w / 2.0 + 0.07, zb + 0.11, 0.0], [c - w / 2.0 - 0.07, zb + 0.11, 0.0], [c - w / 2.0 - 0.07, zb + 0.73, 0.0], [c + w / 2.0 + 0.07, zb + 0.73, 0.0]);
        // goods
        for k in i..j {
            let mut d = Dice::at(pl.p(s.mid(k), 1.0, 0.0));
            let (what, u) = (d.n(4), s.u(k) + if d.f() < 0.5 { 0.42 } else { 0.55 });
            if out < 1.1 { continue }
            match what {
                0 => { let mut z = DOCK; for q in 0..3 { let k = 0.36 - 0.05 * q as f64; self.bx(&pl, "Wood", u - k, u + k, z, z + 0.5, 0.12, 0.12 + 2.0 * k, "bd"); z += 0.5 } }
                1 | 2 => for (q, h) in [(-0.1, 0.45), (0.5, 0.42), (0.18, 0.98)] { let p = pl.p(u + q, 0.0, h); if what == 1 || q > 0.4 { self.barrel(p[0], p[1], DOCK) } },
                _ => { let p = pl.p(u + 0.35, DOCK, 0.75); self.cart(p, &pl) }
            }
        }
    }
    fn barrel(&mut self, x: f64, y: f64, z: f64) {
        if !self.m.near() { return }
        self.stack("Wood", &[[0.23, z], [0.29, z + 0.42], [0.23, z + 0.84]], 8, x, y, 0.0);
        for q in [0.16, 0.6] { let (a, b) = (circle(x, y, z + q, 0.285, 8, 0.0), circle(x, y, z + q + 0.07, 0.29, 8, 0.0)); for i in 0..8 { let j = (i + 1) % 8; self.m.quad("Metal", a[i], a[j], b[j], b[i]) } }
    }
    /// a two-wheeled hand cart with sacks on it, its handles along the wall
    fn cart(&mut self, p: V3, pl: &Pl) {
        if !self.m.near() { return }
        let f = Pl { o: p, ..*pl };
        self.bx(&f, "Wood", -0.65, 0.55, 0.36, 0.44, -0.33, 0.33, "");
        for h in [-0.3, 0.26] { self.bx(&f, "Wood", 0.55, 1.15, 0.38, 0.43, h, h + 0.05, "") }
        self.bx(&f, "Cloth", -0.55, 0.0, 0.44, 0.74, -0.26, 0.26, "d"); self.bx(&f, "Cloth", 0.02, 0.45, 0.44, 0.66, -0.24, 0.24, "d");
        for h in [0.36, -0.4] { let c: Vec<V2> = (0..8).map(|i| { let a = 2.0 * PI * i as f64 / 8.0; [-0.1 + a.cos() * 0.33, 0.33 + a.sin() * 0.33] }).collect(); self.poly(&f, "Metal", &c, h + 0.05); let r: Vec<V2> = c.into_iter().rev().collect(); self.poly(&f, "Metal", &r, h) }
        self.bx(&f, "Metal", 0.42, 0.48, 0.0, 0.36, -0.25, 0.25, "td");
    }
    /// The room behind an open arcade: a paved floor, lamps, a glazed wall at its back; and tables before it.
    fn arcade(&mut self, s: &Side, i: usize, j: usize, m: f64) {
        let (pl, bay) = (s.pl, s.bay());
        let (a, b, h, t) = (s.u(i) + 0.1, s.u(j) - 0.1, -2.7, 3.75);
        let (r, g) = (cl(bay * 0.34, 0.6, 1.2), 0.6);
        let way = |k: usize| (k - i) % 2 == usize::from(j - i > 2); // the middle arch of three is a way in, with its name over it
        for k in i..j { let p = pl.p(s.mid(k), 0.0, 0.0); if way(k) { self.ways.push((1, [p[0], p[1]])) } }
        if self.m.near() {
            self.f4(&pl, "Wood", [a, 0.09, -g], [b, 0.09, -g], [b, 0.09, h], [a, 0.09, h]);
            self.f4(&pl, "Pave", [a, 0.085, 0.0], [b, 0.085, 0.0], [b, 0.085, -g], [a, 0.085, -g]);
            self.q(&pl, "Room", a, b, 0.09, t, h);
            self.f4(&pl, "Room", [a, 0.09, -g], [a, 0.09, h], [a, t, h], [a, t, -g]); self.f4(&pl, "Room", [b, 0.09, h], [b, 0.09, -g], [b, t, -g], [b, t, h]);
            self.f4(&pl, "Room", [a, t, h], [b, t, h], [b, t, -g], [a, t, -g]);
            for k in i..j {
                let c = s.mid(k);
                let f = pl.to(0.0, 0.0, h + DEEP * 0.75 + 0.02);
                self.shop(&f, &Op::round(c, r, 0.09, 3.1), way(k));
                if way(k) { self.ways.pop(); } // (the way in is through the arch)
                self.bx(&pl, "Metal", c - 0.015, c + 0.015, 2.85, t, -1.55, -1.52, "td"); self.bx(&pl, "Glow", c - 0.14, c + 0.14, 2.55, 2.85, -1.68, -1.4, "");
                if !way(k) { let p = pl.p(c, 0.0, -1.55); self.table(p[0], p[1], 0.09, false) }
            }
        }
        let mut k = i;
        while k < j { // every other arch has a name over it; tables stand before the others, green before the piers
            let (c, w) = (s.mid(k), (bay - 0.36).min(2.6));
            if way(k) { self.board(&pl, c, 3.97, w, 0.44, 0.12, true) }
            if m > 1.5 { let p = pl.p(c + if k % 2 == 0 { 0.1 } else { -0.1 }, 0.0, m * 0.56); if !way(k) { self.table(p[0], p[1], 0.08, true) } }
            if k > i && m > 0.5 { let u = s.u(k); self.hedge(&pl, u - (bay / 2.0 - r) + 0.05, u + (bay / 2.0 - r) - 0.05, 0.12, 0.12 + (m - 0.1).min(0.6), 0.08, 1.0) }
            k += 1;
        }
    }
    // ------------------------------------------------------------ SHAPE 1, a plain store
    /// One block of brick under a flat roof, however long: arches with their shutters in even rows, stacks of loading doors,
    /// a straight cornice, and in the middle of the street front one stepped gable over it.
    fn store(&mut self) {
        let (x0, y0, x1, y1, f) = (self.x0, self.y0, self.x1, self.y1, self.f);
        let (w, d, ze) = (x1 - x0, y1 - y0, zf(f));
        if w < 12.6 { return self.house() }
        self.info.area = w * d * f as f64;
        let (z, high) = (ze + 0.1, 0.95); // the parapet stands on the cornice
        for (k, (p, dir, l)) in [([x0, y0], [1.0, 0.0], w), ([x1, y0], [0.0, 1.0], d), ([x1, y1], [-1.0, 0.0], w), ([x0, y1], [0.0, -1.0], d)].into_iter().enumerate() {
            let (pl, back) = (Pl::wall(p, dir), k > 1);
            // an odd number of bays to the main street: the gable stands over the middle three
            let n = rnd((l - 1.0) / self.bay).max(3);
            let n = if k == 0 && n % 2 == 0 { n - 1 } else { n };
            let bay = (l - 1.0) / n as f64;
            // a stack of loading doors in the middle, on a long front one in every seven bays
            let load: Vec<usize> = (0..n).filter(|i| !back && f > 1 && i % 7 == n / 2 % 7).collect();
            let g = match k { 0 => self.front(n), 1 => self.flank(n, &load), _ => vec![G::Win; n] };
            let s = Side { pl, l, c0: 0.5, c1: 0.5, n, f0: 0, f1: f, tone: "Wall", face: if back { Face::Back } else { Face::Street }, load, g, wide: cl(bay * 0.43, 0.85, 1.42), bare: false, tall: false };
            self.side(&s);
            if !back { self.before(&s, if k == 0 { self.ms } else { self.me }) }
            self.cornice(&pl, 0.0, l, z, "Wall", [true; 2], false);
            self.parapet(&pl, l, z, high, "Wall");
            if k == 0 && n > 4 { let gw = bay * 3.0; self.gable(&pl.to((l - gw) / 2.0, 0.0, 0.0), gw, z + high, z + high + cl(gw * 0.24, 1.6, 2.4), "Wall", 0, false, 0.8) }
        }
        self.m.bx("Cobble", x0, y0, ze, x1, y1, z + 0.02, "blrfk");
        let e = 0.42;
        self.info.trays.push(Tray { x0: x0 + e, y0: y0 + e, x1: x1 - e, y1: y1 - e, z: z + 0.02 });
    }
    /// A lot as wide as one house has just that: deep, under a steep roof between two gables.
    fn house(&mut self) {
        let (x0, y0, x1, y1, f) = (self.x0, self.y0, self.x1, self.y1, self.f);
        let (w, d, ze) = (x1 - x0, y1 - y0, zf(f));
        let (nb, ny) = (if w < 9.4 { 3 } else { 5 }, rnd(d / (self.bay + 0.1)).max(2));
        self.info.area = w * d * f as f64;
        let rise = cl(w * 0.5, 2.9, 5.4);
        let style = u8::from(self.luck(2).f() < 0.35);
        for back in [false, true] {
            let pl = if back { Pl::wall([x1, y1], [-1.0, 0.0]) } else { Pl::wall([x0, y0], [1.0, 0.0]) };
            let s = Side { pl, l: w, c0: 0.3, c1: 0.3, n: nb, f0: 0, f1: f, tone: "Wall", face: if back { Face::Back } else { Face::Street }, load: if back { vec![] } else { vec![nb / 2] }, g: if back { vec![G::Win; nb] } else { self.front(nb) }, wide: cl((w - 0.6) / nb as f64 * 0.44, 0.85, 1.42), bare: false, tall: false };
            self.side(&s);
            if !back { self.before(&s, self.ms) }
            self.gable(&pl, w, ze, ze + rise, "Wall", style, !back, s.wide * 0.62);
        }
        // the roof between the gables; its eaves lie on the cornice
        let e = w / 2.0 + EAVE;
        self.house_roof(&Roof { pl: Pl::new([(x0 + x1) / 2.0, y0 + 0.45, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]), u0: -e, u1: e, um: 0.0, len: d - 0.9, ze, z0: ze, zr: ze + rise });
        for (pl, back) in [(Pl::wall([x1, y0], [0.0, 1.0]), false), (Pl::wall([x0, y1], [0.0, -1.0]), true)] {
            let load = if back { vec![] } else { self.lucams(ny) };
            let s = Side { pl, l: d, c0: 0.45, c1: 0.45, n: ny, f0: 0, f1: f, tone: "Wall", face: if back { Face::Back } else { Face::Street }, g: if back { vec![G::Win; ny] } else { self.flank(ny, &load) }, load: load.clone(), wide: cl((d - 0.9) / ny as f64 * 0.43, 0.85, 1.42), bare: false, tall: false };
            self.side(&s);
            if !back { self.before(&s, self.me) }
            for k in load { self.lucarne(&s, k, ze, rise / e, rise) }
            self.cornice(&pl, 0.45, d - 0.45, ze, "Wall", [false; 2], true);
        }
    }
    /// Everything that stands on the house's roof: dormers over the wall's own bays, a vent along the ridge, chimneys, and a
    /// terrace cut into the east slope.
    fn house_roof(&mut self, r: &Roof) {
        let d = self.y1 - self.y0;
        let ny = rnd(d / (self.bay + 0.1)).max(2);
        let bay = (d - 0.9) / ny as f64;
        let u = |k: f64| bay * k; // (the roof starts where the first bay does)
        let mut dice = self.luck(20);
        let mut taken: Vec<usize> = vec![];
        let mut cut = None;
        if ny >= 4 && r.u1 > 3.4 {
            let k = if self.cut_low(ny) { 1 } else { ny - 3 };
            cut = Some((u(k as f64), u(k as f64 + 2.0) - if self.lucams(ny).contains(&(k + 2)) { 0.5 } else { 0.0 }, 2.75)); // (clear of the gable beside it)
            taken.extend([k, k + 1]);
        }
        for k in self.lucams(ny) { taken.extend([k, k.saturating_sub(1), k + 1]) }
        let tan = r.tan(true);
        let slant = (1.0 + tan * tan).sqrt();
        self.roof(r, cut.map(|c| (c.0, c.1, c.2 * slant)), None);
        if let Some((a, b, deep)) = cut { self.terrace(r, a, b, deep, "Wall") }
        for right in [true, false] {
            let (s, t) = (r.eave(right), r.tan(right));
            let from = usize::from(ny > 3 && dice.f() < 0.5);
            for k in (from..ny).step_by(2) {
                if right && taken.contains(&k) { continue }
                if k == 0 && ny > 2 || (k + 1 == ny && ny > 2) { continue }
                let v = if right { u(k as f64 + 0.5) } else { u((ny - 1 - k) as f64 + 0.5) };
                self.dormer(&s, v, r.ze, t, EAVE + 0.55, cl(bay * 0.55, 1.3, 1.8));
            }
        }
        // the vent: a louvred box along the middle of the ridge, on a long one several
        let nv = rnd(r.len / 26.0).max(1);
        let l = r.len / nv as f64;
        for i in 0..nv { let c = l * (i as f64 + 0.5); self.vent(&r.pl.to(r.um, 0.0, 0.0), c - (l * 0.18).max(1.3), c + (l * 0.18).max(1.3), r.zr - 0.55, r.zr + 0.55, 0.62) }
        // chimneys through the west slope
        let x = r.u0 + EAVE + 0.55;
        for (q, at) in [(0.24 + 0.1 * dice.f(), 0), (0.78, 1)] {
            if at == 1 && (d < 16.0 || dice.f() < 0.4) { continue }
            let v = u((q * ny as f64).round().max(1.0));
            let p = r.pl.p(x, v, 0.0);
            self.chimney(p[0], p[1], r.ze, r.zr + dice.u(0.1, 0.8), 0.85, 1.35);
        }
    }
    /// A small window house on a slope: `s` is the eave line's frame, e how far in its front stands.
    fn dormer(&mut self, s: &Pl, u: f64, ze: f64, tan: f64, e: f64, w: f64) {
        let f = s.to(0.0, 0.0, -e);
        let (zb, k, up) = (ze + e * tan, w / 2.0, 0.62);
        let zt = zb + 1.35;
        let (a, b) = (u - k, u + k);
        self.q(&f, "Trim", a, b, zb, zt, 0.0);
        self.poly(&f, "Trim", &[[a, zt], [b, zt], [u, zt + up]], 0.0);
        let o = Op::round(u, k - 0.24, zb + 0.22, zt + 0.12);
        self.gl(&f, "Glass", &o.ring(0.0, self.m.pick(5, 3, 1).max(2)), 0.03);
        self.bx(&f, "Frame", u - 0.04, u + 0.04, o.zb, o.top(), 0.03, 0.09, "btd");
        self.bx(&f, "Frame", o.a(), o.b(), o.zs - 0.05, o.zs + 0.05, 0.03, 0.09, "blr");
        let back = (zt - zb) / tan;
        self.f3(&f, "RoofD", [a, zb, 0.0], [a, zt, 0.0], [a, zt, -back]);
        self.f3(&f, "RoofD", [b, zb, 0.0], [b, zt, -back], [b, zt, 0.0]);
        let (g, l, ridge) = (0.16, 0.12, -(zt + up - zb) / tan);
        let z = zt - l * up / k;
        self.f4(&f, "RoofB", [u, zt + up, ridge], [a - l, z, -back - 0.1], [a - l, z, g], [u, zt + up, g]);
        self.f4(&f, "RoofB", [u, zt + up, g], [b + l, z, g], [b + l, z, -back - 0.1], [u, zt + up, ridge]);
        if self.m.near() { // the edge of its roof, seen from the street
            for (p, q) in [([a - l, z], [u, zt + up]), ([u, zt + up], [b + l, z])] { self.poly(&f, "RoofD", &[[p[0], p[1] - 0.12], [q[0], q[1] - 0.12], q, p], g); self.f4(&f, "RoofD", [q[0], q[1] - 0.12, g], [p[0], p[1] - 0.12, g], [p[0], p[1] - 0.12, 0.0], [q[0], q[1] - 0.12, 0.0]) }
        }
    }
    /// `r` a frame lying along the ridge
    fn vent(&mut self, r: &Pl, a: f64, b: f64, z0: f64, z1: f64, k: f64) {
        let up = 0.42;
        self.bx(r, "Frame", -k, k, a, b, z0, z1, "bf");
        if self.m.near() { for s in [-1.0, 1.0] { for i in 0..3 { let z = z1 - 0.16 - 0.2 * i as f64; let (p, q) = if s > 0.0 { (k, k + 0.06) } else { (-k - 0.06, -k) }; self.bx(r, "RoofB", p, q, a + 0.1, b - 0.1, z - 0.08, z + 0.03, if s > 0.0 { "l" } else { "r" }) } } }
        let (e, g) = (k + 0.2, 0.2);
        self.f4(r, "RoofB", [e, a - g, z1], [e, b + g, z1], [0.0, b + g, z1 + up], [0.0, a - g, z1 + up]);
        self.f4(r, "RoofB", [-e, b + g, z1], [-e, a - g, z1], [0.0, a - g, z1 + up], [0.0, b + g, z1 + up]);
        self.f3(r, "RoofD", [-e, a - g, z1], [e, a - g, z1], [0.0, a - g, z1 + up]); self.f3(r, "RoofD", [e, b + g, z1], [-e, b + g, z1], [0.0, b + g, z1 + up]);
        self.f4(r, "RoofD", [-e, b + g, z1], [e, b + g, z1], [e, a - g, z1], [-e, a - g, z1]);
    }
    fn chimney(&mut self, x: f64, y: f64, z0: f64, z1: f64, w: f64, d: f64) {
        let (a, b) = (w / 2.0, d / 2.0);
        self.m.bx("WallB", x - a, y - b, z0, x + a, y + b, z1, "bt");
        self.m.bx("Trim", x - a - 0.13, y - b - 0.13, z1, x + a + 0.13, y + b + 0.13, z1 + 0.26, "");
        if self.m.near() { self.m.bx("WallC", x - a - 0.07, y - b - 0.07, z1 - 0.55, x + a + 0.07, y + b + 0.07, z1 - 0.38, ""); for s in [-0.3, 0.3] { let p = ngon(x, y + d * s, 0.17, 6, 0.0); let q = ngon(x, y + d * s, 0.13, 6, 0.0); self.m.loft("Pot", &p, &q, z1 + 0.26, z1 + 0.75); self.m.poly("Shade", &q.iter().map(|c| at(*c, z1 + 0.75)).collect::<Vec<_>>()) } }
        else { self.m.bx("Pot", x - 0.13, y - b + 0.15, z1 + 0.26, x + 0.13, y + b - 0.15, z1 + 0.62, "b") }
    }
    /// A terrace cut into the east slope: paved, behind a brick breastwork, with a glazed wall at its back.
    fn terrace(&mut self, r: &Roof, a: f64, b: f64, deep: f64, tone: &str) {
        let (s, t, z) = (r.eave(true), r.tan(true), r.ze + 0.06);
        let top = r.ze + deep * t;
        self.f4(&s, "Wood", [a, z, 0.0], [b, z, 0.0], [b, z, -deep], [a, z, -deep]);
        let k = s.to(0.0, 0.0, -deep);
        self.q(&k, "Trim", a, b, z, top, 0.0);
        let n = 4;
        let w = (b - a - 0.6) / n as f64;
        for i in 0..n { let u = a + 0.3 + w * i as f64; self.gl(&k, "Glass", &[[u + 0.09, z + 0.1], [u + w - 0.09, z + 0.1], [u + w - 0.09, top - 0.35], [u + 0.09, top - 0.35]], 0.03) }
        self.f3(&s, tone, [a, r.ze, 0.0], [a, r.ze, -deep], [a, top, -deep]);
        self.f3(&s, tone, [b, r.ze, 0.0], [b, top, -deep], [b, r.ze, -deep]);
        // stone round the cut, and the breastwork
        let (pl, _) = r.slope(true);
        let v = deep * (1.0 + t * t).sqrt();
        for (p, q) in [(a - 0.25, a + 0.02), (b - 0.02, b + 0.25)] { self.lid(&pl, "Trim", p, q, 0.0, v + 0.25, -0.05, 0.14, "b") }
        self.bx(&pl, "Trim", a, b, v - 0.02, v + 0.25, -0.05, 0.14, "blr");
        self.bx(&s, tone, a - 0.2, b + 0.2, r.ze, r.ze + 0.85, -0.62, -0.28, "td"); self.lid(&s, "Trim", a - 0.28, b + 0.28, r.ze + 0.85, r.ze + 1.02, -0.7, -0.2, "d");
        // a hedge inside it, a table under a parasol
        let g = s.p((a + b) / 2.0, 0.0, -deep / 2.0 - 0.25);
        self.hedge(&s, a + 0.15, b - 0.15, -1.1, -0.65, z, 1.15);
        self.table(g[0], g[1] - (b - a) * 0.2, z, true);
        self.pot(g[0] - 0.4, g[1] + (b - a) * 0.36, z, 1.5);
    }
    // ------------------------------------------------------------ plants and furniture
    /// a trough of green along a wall frame, from h0 to h1 out of it
    #[allow(clippy::too_many_arguments)]
    fn hedge(&mut self, s: &Pl, a: f64, b: f64, h0: f64, h1: f64, z: f64, h: f64) {
        self.bx(s, "Wood", a, b, z, z + h * 0.42, h0, h1, "");
        if !self.m.near() { if self.m.mid() || h > 0.9 { self.bx(s, "Leaf", a + 0.02, b - 0.02, z + h * 0.4, z + h * 0.93, h0 + 0.03, h1 - 0.03, "d") }
            if self.m.mid() { let n = rnd((b - a) / 1.1).max(1); for i in 0..n { let c = a + (b - a) * (i as f64 + 0.5) / n as f64; self.m_top(s, if i % 2 == 0 { "Green" } else { "Bloom" }, c, z + h * 0.93, h0, h1) } }
            return }
        let (n, k) = (rnd((b - a) / if self.lean { 0.85 } else { 0.5 }).max(1), (h1 - h0) / 2.0);
        for i in 0..n {
            let p = s.p(a + (b - a) * (i as f64 + 0.5) / n as f64, z + h * 0.36, (h0 + h1) / 2.0);
            let mut d = Dice::at(p);
            self.bush(p[0], p[1], p[2], (k * 1.15).max(if self.lean { 0.42 } else { 0.27 }), h * d.u(0.52, 0.74), ["Leaf", "Leaf", "Green", "Bloom"][d.n(4)]);
        }
    }
    /// a patch of another plant on a hedge, for the middle distance
    fn m_top(&mut self, s: &Pl, m: &str, c: f64, z: f64, h0: f64, h1: f64) {
        self.f4(s, m, [c - 0.16, z + 0.03, h1 - 0.06], [c + 0.16, z + 0.03, h1 - 0.06], [c + 0.16, z + 0.03, h0 + 0.06], [c - 0.16, z + 0.03, h0 + 0.06]);
    }
    fn stack(&mut self, m: &str, l: &[V2], n: usize, x: f64, y: f64, t: f64) {
        let rg: Vec<Vec<V3>> = l.iter().map(|q| circle(x, y, q[1], q[0], n, t)).collect();
        for w in rg.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(m, w[0][i], w[0][j], w[1][j], w[1][i]) } }
        self.m.poly(m, &rg[rg.len() - 1]);
    }
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64, m: &str) {
        if self.m.l == 2 { return }
        self.stack(m, &[[r * 0.8, z], [r, z + h * 0.45], [r * 0.5, z + h]], self.m.pick(if self.lean { 5 } else { 6 }, 4, 3), x, y, x * 3.0 + y);
    }
    fn pot(&mut self, x: f64, y: f64, z: f64, h: f64) {
        self.m.bx("Pot", x - 0.24, y - 0.24, z, x + 0.24, y + 0.24, z + 0.42, "b");
        self.bush(x, y, z + 0.4, 0.36, h - 0.4, "Leaf");
    }
    /// a round table with two or three chairs, and a parasol over it
    fn table(&mut self, x: f64, y: f64, z: f64, shade: bool) {
        let mut d = Dice::at([x, y, z]);
        if shade {
            let (n, r, zc) = (self.m.pick(8, 6, 5), 1.15, z + 2.1);
            let (a, m) = (circle(x, y, zc, r, n, 0.2), if d.f() < 0.5 { "Cloth" } else { "Awning" });
            let top = [x, y, zc + 0.5];
            for i in 0..n { let j = (i + 1) % n; self.m.poly(m, &[a[i], a[j], top]); if self.m.near() { self.m.poly(m, &[a[j], a[i], [x, y, zc + 0.44]]) } }
            self.m.bx("Metal", x - 0.03, y - 0.03, z, x + 0.03, y + 0.03, zc + 0.4, "bt");
        }
        if !self.m.near() { return }
        self.m.prism("Trim", &ngon(x, y, 0.42, 8, 0.0), z + 0.7, z + 0.76, Some("Trim"), Some("Trim"));
        self.m.bx("Metal", x - 0.04, y - 0.04, z, x + 0.04, y + 0.04, z + 0.7, "bt");
        let (t, k) = (d.f() * 6.0, 2 + d.n(2));
        for i in 0..k {
            let a = t + 2.0 * PI * i as f64 / k as f64;
            let ax = [a.cos(), a.sin(), 0.0];
            let ay = [-a.sin(), a.cos(), 0.0];
            let o = |r: f64, z0: f64| [x + a.cos() * r, y + a.sin() * r, z + z0];
            self.m.obox("Wood", o(0.78, 0.42), ax, ay, Z, 0.4, 0.4, 0.05, ""); self.m.obox("Wood", o(0.97, 0.47), ax, ay, Z, 0.05, 0.4, 0.42, "b");
            for (p, q) in [(0.6, -0.17), (0.6, 0.17), (0.95, -0.17), (0.95, 0.17)] { let c = o(p, 0.0); self.m.obox("Metal", [c[0] + ay[0] * q, c[1] + ay[1] * q, c[2]], ax, ay, Z, 0.04, 0.04, 0.42, "bt") }
        }
    }
    /// what the bays of the south front hold, and those of the whole east front
    fn front(&self, n: usize) -> Vec<G> {
        let mut g: Vec<G> = match self.lot.ground { 1 => vec![G::Dock; n], 2 => (0..n).map(|k| G::Shop(k % 2 == 0)).collect(), _ => vec![G::Arcade; n] };
        if self.lot.ground == 1 { g[n - 1] = G::Door }
        if self.lot.ground == 2 { g[n / 2] = G::Door; for k in [n / 2 - 1, n / 2 + 1] { g[k] = G::Shop(true) } }
        g
    }
    fn flank(&self, ny: usize, load: &[usize]) -> Vec<G> {
        let near = (ny / 2).clamp(1, 4);
        let mut g: Vec<G> = (0..ny).map(|k| match self.lot.ground { 1 => G::Win, 2 if k < near => G::Shop(k % 2 == 0), 3 if k < near => G::Bistro, _ => G::Win }).collect();
        for k in load.iter().skip(1) { g[*k] = G::Gate }
        if let Some(k) = load.first() { g[*k] = if self.lot.ground == 1 { G::Gate } else { G::Door } } else if self.lot.ground != 1 { g[near.min(ny - 1)] = G::Door }
        g
    }
    /// The bays of the east front that have a stack of loading doors and a gable of their own: one, on a long front one in
    /// every seven, clear of the terrace at its other end.
    fn lucams(&self, ny: usize) -> Vec<usize> {
        if ny < 5 { return vec![] }
        let e = if ny > 7 { 2 } else { 1 };
        (0..ny - e).step_by(7).filter(|k| *k == 0 || k + e + 5 < ny).map(|k| if self.cut_low(ny) { ny - 1 - e - k } else { e + k }).collect()
    }
    /// the terrace lies towards the street corner (or else towards the back)
    fn cut_low(&self, ny: usize) -> bool { ny < 6 || self.luck(5).f() < 0.6 }
    /// The brick gable over that stack: it breaks through the eaves with the last pair of doors and a beam in it, and its own
    /// ridge runs back into the slope (whose pitch is `tan`, its height `rise`).
    fn lucarne(&mut self, s: &Side, k: usize, ze: f64, tan: f64, rise: f64) {
        let (w, h0) = (s.bay() + if s.n == 5 { -0.1 } else { 0.5 }, EAVE - 0.12); // the slope starts at the cornice's edge
        let (c, a, b) = (w / 2.0, 0.0, w);
        let f = s.pl.to(s.mid(k) - c, 0.0, h0);
        let zp = ze + (rise - 0.3).min(3.55);
        let zw = zp - c * 0.62;
        let back = |z: f64| -((z - ze) / tan - 0.12).max(0.0);
        let o = Op { c, r: s.wide * 0.62, zb: ze + 0.1, zs: zw - 0.24, rise: 0.24 };
        // front, cheeks, and the foot of it in the eaves
        if self.m.mid() { self.cell(&f, s.tone, a, b, ze - 0.24, zw, &o, DEEP) } else { self.q(&f, s.tone, a, b, ze - 0.24, zw, 0.0) }
        self.poly(&f, s.tone, &[[a, zw], [b, zw], [c, zp]], 0.0);
        self.f3(&f, s.tone, [a, ze, 0.0], [a, zw, 0.0], [a, zw, back(zw)]); self.f3(&f, s.tone, [b, ze, 0.0], [b, zw, back(zw)], [b, zw, 0.0]);
        self.f4(&f, s.tone, [a, ze - 0.24, -h0], [a, ze - 0.24, 0.0], [a, ze + LIP, 0.0], [a, ze + LIP, -h0]); self.f4(&f, s.tone, [b, ze - 0.24, 0.0], [b, ze - 0.24, -h0], [b, ze + LIP, -h0], [b, ze + LIP, 0.0]);
        self.doors(&f, &o, false);
        for u in [o.a() - 0.26, o.b()] { self.bx(&f, "Trim", u, u + 0.26, ze, zw, 0.0, 0.10, "b") }
        self.bx(&f, "Trim", o.a() - 0.36, o.b() + 0.36, zw, zw + 0.24, 0.0, 0.16, "b");
        self.band(&f, "Trim", a - 0.1, b + 0.1, ze - 0.24, ze + 0.1, 0.24, "b");
        // the roof, with a stone coping on its front edge
        let (g, y) = (0.18, zw - 0.18 * 0.62);
        self.f4(&f, "Roof", [c, zp + 0.05, back(zp)], [a - g, y + 0.05, back(y)], [a - g, y + 0.05, 0.0], [c, zp + 0.05, 0.0]);
        self.f4(&f, "Roof", [c, zp + 0.05, 0.0], [b + g, y + 0.05, 0.0], [b + g, y + 0.05, back(y)], [c, zp + 0.05, back(zp)]);
        self.ribbon(&f, "Trim", &[[a - g, y], [c, zp], [b + g, y]], 0.22, -0.3, 0.14);
        // the hoist beam under the peak
        self.bx(&f, "Metal", c - 0.11, c + 0.11, zw + 0.36, zw + 0.58, 0.0, 1.2, "b");
        if self.m.near() { self.bx(&f, "Metal", c - 0.05, c + 0.05, zw - 0.05, zw + 0.36, 0.85, 1.05, "t"); self.bx(&f, "Wood", c - 0.02, c + 0.02, zw - 1.7, zw - 0.05, 0.93, 0.97, "t"); self.bx(&f, "Metal", c - 0.07, c + 0.07, zw - 1.95, zw - 1.7, 0.88, 1.02, "") }
    }
    /// A gable that stands over its roof, stepped or round, coped with stone; on the street with the top loading door in it.
    #[allow(clippy::too_many_arguments)]
    fn gable(&mut self, pl: &Pl, w: f64, ze: f64, zr: f64, tone: &str, style: u8, front: bool, lr: f64) {
        let (c, hw, t) = (w / 2.0, w / 2.0, if style == 2 { 0.4 } else { 0.45 });
        let line = |u: f64| zr - (u - c).abs() / hw * (zr - ze); // the roof behind it
        let mut half: Vec<V2> = vec![]; // from the left end to the middle
        if style == 2 { // low: a straight rake between two blocks of stone
            half.extend([[0.0, ze + 0.42], [c, zr + 0.42]]);
        } else if style == 1 {
            let (r, k, m) = (hw * 0.54, rnd(hw * 0.46 / 0.95).max(2), self.m.pick(6, 4, 3)); // two or three steps, then half a circle
            for i in 0..k { let (a, b) = ((hw - r) * i as f64 / k as f64, (hw - r) * (i + 1) as f64 / k as f64); let z = line(b) + 0.32; half.push([a, z]); half.push([b, z]) }
            let base = line(hw - r) + 0.75;
            half.push([hw - r, base]);
            for i in 1..=m { let s = PI / 2.0 * i as f64 / m as f64; half.push([c - r * s.cos(), base + (zr + 0.6 - base) * s.sin()]) }
        } else {
            let slim = hw < 2.6; // (a narrow one: a block with one step on each side, clear of its doors)
            let mid = if slim { lr + 0.42 } else { cl(hw * 0.24, 0.75, 1.2) };
            let k = rnd((hw - mid) / 0.85).max(if slim { 1 } else { 2 });
            let k = if self.m.l == 2 { k.min(if self.lean { 2 } else { 3 }) } else { k };
            for i in 0..k { let (a, b) = ((hw - mid) * i as f64 / k as f64, (hw - mid) * (i + 1) as f64 / k as f64); let z = line(b) + 0.32; half.push([a, z]); half.push([b, z]) }
            half.push([hw - mid, zr + 0.6]); half.push([c, zr + 0.6]);
        }
        let mut p = half.clone();
        p.extend(half.iter().rev().skip(1).map(|q| [w - q[0], q[1]]));
        let o = Op { c, r: lr, zb: ze + 0.12, zs: ze + 2.15, rise: 0.24 };
        // the face in upright strips, the back likewise
        let mut cut: Vec<f64> = p.iter().map(|q| q[0]).collect();
        let hole = front && self.m.mid();
        let arc = o.arc(0.0, self.segs(&o));
        if hole { cut.extend(arc.iter().map(|q| q[0])) }
        cut.sort_by(f64::total_cmp); cut.dedup_by(|a, b| (*a - *b).abs() < 1e-4);
        for q in cut.windows(2) {
            let (a, b) = (q[0], q[1]);
            let (ta, tb) = (on(&p, a, true), on(&p, b, false));
            let (mut za, mut zb) = (ze, ze);
            if hole && a > o.a() - 1e-4 && b < o.b() + 1e-4 {
                self.q(pl, tone, a, b, ze, o.zb, 0.0);
                za = on(&arc, a, true); zb = on(&arc, b, false);
                self.f4(pl, tone, [a, za, -t], [b, zb, -t], [b, zb, 0.0], [a, za, 0.0]);
            }
            self.poly(pl, tone, &[[a, za], [b, zb], [b, tb], [a, ta]], 0.0);
            self.f4(pl, tone, [b, ze, -t], [a, ze, -t], [a, ta, -t], [b, tb, -t]);
        }
        // copings on what lies, brick on what stands
        let mut run: Vec<V2> = vec![p[0]];
        let mut runs = vec![];
        for w in p.windows(2) {
            let (a, b) = (w[0], w[1]);
            if (b[0] - a[0]).abs() > 1e-4 { run.push(b); continue }
            if run.len() > 1 { runs.push(std::mem::take(&mut run)) }
            run = vec![b];
            let (z0, z1) = (a[1].min(b[1]), a[1].max(b[1]));
            if b[1] > a[1] { self.f4(pl, tone, [a[0], z0, -t], [a[0], z0, 0.0], [a[0], z1, 0.0], [a[0], z1, -t]) } else { self.f4(pl, tone, [a[0], z0, 0.0], [a[0], z0, -t], [a[0], z1, -t], [a[0], z1, 0.0]) }
        }
        if run.len() > 1 { runs.push(run) }
        for mut r in runs {
            let k = r.len() - 1;
            if r.len() == 2 { let (l, h) = (r[0][0] > 0.01 && r[0][0] >= c - 1.3, r[k][0] < w - 0.01 && r[k][0] <= c + 1.3); if r[0][0] < c && (r[k][0] < c || l) && r[0][0] > 0.01 { r[0][0] -= 0.09 } if r[k][0] > c && (r[0][0] > c || h) && r[k][0] < w - 0.01 { r[k][0] += 0.09 } }
            self.ribbon(pl, "Trim", &r, 0.2, -t - if style == 2 { 0.0 } else { 0.08 }, 0.12);
        }
        for (u, n) in [(0.0, 1.0), (w, -1.0)] { let z = p[0][1]; if n > 0.0 { self.f4(pl, tone, [u, ze, -t], [u, ze, 0.0], [u, z, 0.0], [u, z, -t]) } else { self.f4(pl, tone, [u, ze, 0.0], [u, ze, -t], [u, z, -t], [u, z, 0.0]) } }
        if style == 2 {
            for (a, b) in [(-0.1, 0.62), (w - 0.62, w + 0.1)] { self.bx(pl, "Trim", a, b, ze + 0.12, ze + 0.95, -t - 0.1, 0.2, "") }
        }
        if (style == 2 || !front) && self.m.mid() { // a round window
            let (z, r) = (ze + (zr - ze) * if style == 2 { 0.32 } else { 0.42 }, if style == 2 { 0.42 } else { cl((zr - ze) * 0.16, 0.42, 0.75) });
            let disc = |r: f64| (0..10).map(|i| { let a = 2.0 * PI * i as f64 / 10.0; [c + a.cos() * r, z + a.sin() * r] }).collect::<Vec<V2>>();
            self.poly(pl, "Ring", &disc(r + 0.2), 0.05); self.gl(pl, "Glass", &disc(r), 0.07);
            if self.m.near() { self.q(pl, "Frame", c - 0.04, c + 0.04, z - r, z + r, 0.10); self.q(pl, "Frame", c - r, c + r, z - 0.04, z + 0.04, 0.10) }
        }
        if !front { return }
        for k in [(o.a(), 1), (o.b(), 0)] { let (u, z, y) = (k.0, o.zb, o.zs); if hole { if k.1 == 1 { self.f4(pl, tone, [u, z, 0.0], [u, z, -t], [u, y, -t], [u, y, 0.0]) } else { self.f4(pl, tone, [u, z, -t], [u, z, 0.0], [u, y, 0.0], [u, y, -t]) } } }
        self.doors(pl, &o, false);
        for u in [o.a() - 0.3, o.b()] { self.bx(pl, "Trim", u, u + 0.3, ze, o.top() + 0.1, 0.0, 0.10, "bd") }
        self.bx(pl, "Trim", o.a() - 0.36, o.b() + 0.36, o.top() + 0.08, o.top() + 0.38, 0.0, 0.16, "b");
        self.bx(pl, "Trim", o.a() - 0.36, o.b() + 0.36, ze - 0.14, ze + 0.12, 0.0, 0.42, "b");
        self.hoist(pl, c, o.top() + 0.62);
    }
    /// The hoist: an iron beam out of the gable under a little roof of its own, a wheel and a rope.
    fn hoist(&mut self, pl: &Pl, u: f64, z: f64) {
        let e = 1.35;
        self.bx(pl, "Metal", u - 0.13, u + 0.13, z, z + 0.26, 0.0, e, "b");
        let k = 0.62;
        for s in [-1.0, 1.0] {
            let (a, b) = ([u, z + 0.75, 0.0], [u + s * k, z + 0.28, 0.0]);
            let (c, d) = ([b[0], b[1], e + 0.12], [u, z + 0.75, e + 0.12]);
            if s > 0.0 { self.f4(pl, "Roof", d, c, b, a); if self.m.near() { self.f4(pl, "Roof", a, b, c, d) } } else { self.f4(pl, "Roof", a, b, c, d); if self.m.near() { self.f4(pl, "Roof", d, c, b, a) } }
        }
        self.f3(pl, "Accent", [u - k, z + 0.28, e + 0.02], [u + k, z + 0.28, e + 0.02], [u, z + 0.75, e + 0.02]);
        if self.m.near() { self.bx(pl, "Metal", u - 0.05, u + 0.05, z - 0.45, z, e - 0.4, e - 0.1, "t"); self.bx(pl, "Wood", u - 0.02, u + 0.02, z - 2.6, z - 0.45, e - 0.27, e - 0.23, "t"); self.bx(pl, "Metal", u - 0.07, u + 0.07, z - 2.85, z - 2.6, e - 0.32, e - 0.18, "") }
    }
    /// Both slopes in bands of two slates, seams, a lead ridge. A cut (u0, u1 along the eave, how far up) is left open.
    fn roof(&mut self, r: &Roof, cut_r: Option<(f64, f64, f64)>, cut_l: Option<(f64, f64, f64)>) {
        for (right, cut) in [(true, cut_r), (false, cut_l)] {
            let (pl, l) = r.slope(right);
            for &(a, b, m) in if self.m.l == 2 { &SLATES[5..] } else { &SLATES[..5] } {
                let (a, b) = (a * l, b * l);
                match cut {
                    Some((u0, u1, v)) if a < v - 1e-3 => { self.q(&pl, m, 0.0, u0, a, b, 0.0); self.q(&pl, m, u1, r.len, a, b, 0.0); if b > v + 1e-3 { self.q(&pl, m, u0, u1, v, b, 0.0) } }
                    _ => self.q(&pl, m, 0.0, r.len, a, b, 0.0),
                }
            }
            if self.m.near() {
                let n = rnd(r.len / if self.lean { 3.0 } else { 1.5 }).max(2);
                for i in 1..n { let u = r.len * i as f64 / n as f64; let v = cut.filter(|c| u > c.0 - 0.1 && u < c.1 + 0.1).map_or(0.0, |c| c.2 + 0.2); if v < l { self.bx(&pl, "RoofD", u - 0.045, u + 0.045, v, l, 0.0, 0.05, "btd") } }
            }
        }
        self.bx(&r.pl, "RoofD", r.um - 0.2, r.um + 0.2, 0.0, r.len, r.zr - 0.14, r.zr + 0.1, "b");
    }
    // ------------------------------------------------------------ SHAPE 2, one block under a roof of slates
    /// One block under one low roof, with a carriage arch in the middle of its street front.
    fn carriage(&mut self) {
        let (x0, y0, x1, y1, f) = (self.x0, self.y0, self.x1, self.y1, self.f);
        let (w, d, ze) = (x1 - x0, y1 - y0, zf(f));
        self.info.area = w * d * f as f64;
        // the gatehouse; on a narrow lot it stands at the end away from the corner
        let gw = cl(w * 0.32, 4.2, 7.4);
        let up = if f > 2 && gw > 5.6 { 2 } else { 1 };
        let g = Gate { x: if w < 12.5 { x0 } else { (x0 + x1 - gw) / 2.0 }, w: gw, up, o: Op::round(gw / 2.0, (gw / 2.0 - 0.85).min(if up > 1 { 2.2 } else { 1.65 }), 0.08, if up > 1 { 7.2 } else { 3.95 }) };
        // the roof: low, up to a ridge over the middle, or to a flat deck where the block is too deep for that
        let half = w.min(d) / 2.0;
        let run = if half < 6.3 { half + EAVE } else { 4.8 };
        let zr = ze + run * 0.52;
        let south = Pl::wall([x0, y0], [1.0, 0.0]);
        let (a, b) = (g.x - x0, g.x + gw - x0);
        if a > 0.1 { self.stretch(&south, a, [true, false], true, false, [run, zr]) }
        self.stretch(&south.to(b, 0.0, 0.0), w - b, [false, true], true, true, [run, zr]);
        self.gatehouse(&g, run);
        self.stretch(&Pl::wall([x1, y0], [0.0, 1.0]), d, [true; 2], false, false, [run, zr]);
        self.rear(&Pl::wall([x1, y1], [-1.0, 0.0]), w);
        self.rear(&Pl::wall([x0, y1], [0.0, -1.0]), d);
        self.hipped([x0, y0, x1, y1], ze, run, zr);
        self.skylights([x0, y0, x1, y1], &g, ze, run, zr);
        if half - run > 1.0 { self.deck_lights([x0 + half, y0 + half, x1 - half, y1 - half], zr) }
        // what stands on the ridge, or on the deck beside its lights: a tank house at the back, two chimneys, a vent
        let (across, off, ym) = (w >= d, if half - run > 1.0 { 2.4 } else { 0.0 }, (y0 + y1) / 2.0);
        if f > 3 { self.tank_house(x0 + half, if across { ym } else { y1 - half }, ze, zr, if half > 4.4 { 1.7 } else { 1.35 }) }
        let at = if across { [[x0 + w * 0.3, ym + off], [x1 - half - 0.6, ym + off]] } else { [[x0 + half + off, y0 + d * 0.36], [x0 + half + off, y1 - half - 4.4]] };
        for (k, c) in at.iter().enumerate() { if k == 0 || w.max(d) > 22.0 { self.chimney(c[0], c[1], ze, zr + 1.3, 0.85, 1.35) } }
        let long = cl(if across { w } else { d } * 0.07, 1.3, 4.0);
        let v = if across { Pl::new([x1 - w * 0.26, ym - off, 0.0], [0.0, -1.0, 0.0], [1.0, 0.0, 0.0]) } else { Pl::new([x0 + half + off, y0 + d * 0.62, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]) };
        if w.max(d) > 16.0 { self.vent(&v, -long, long, zr - 0.4, zr + 0.5, 0.6) }
    }
    /// A street front of shape 2, or the part of it beside the gatehouse: bays under the cornice, and in a long one pavilions
    /// with a low gable. `door`: the way in to the floors is here. `ridge`: how far in and how high the roof's ridge lies.
    fn stretch(&mut self, pl: &Pl, l: f64, ends: [bool; 2], south: bool, door: bool, ridge: [f64; 2]) {
        let (f, ze, ground) = (self.f, zf(self.f), self.lot.ground);
        let parts = self.pavilions(l);
        for (k, &(a, b, pav)) in parts.iter().enumerate() {
            let (p, len, last) = (pl.to(a, 0.0, if pav { OUT } else { 0.0 }), b - a, k + 1 == parts.len());
            let n = if pav { 3 } else { rnd((len - 0.8) / self.bay).max(1) };
            let load = if f < 2 { vec![] } else if pav { vec![1] } else if n > 4 && parts.len() == 1 { vec![n / 2] } else { vec![] };
            let mut g: Vec<G> = match (south, ground) {
                (true, 1) => vec![G::Dock; n], (true, 2) => (0..n).map(|i| G::Shop(i % 2 == 0)).collect(), (true, _) => vec![G::Arcade; n],
                _ if k == 0 => self.flank(n, &load),
                _ => (0..n).map(|i| if load.contains(&i) { G::Gate } else { G::Win }).collect(),
            };
            if door && ground == 1 && last { g[n - 1] = G::Door }
            if door && ground == 2 && k == 0 && n > 1 { g[0] = G::Door; g[1] = G::Shop(true) }
            let s = Side { pl: p, l: len, c0: 0.4, c1: 0.4, n, f0: 0, f1: f, tone: "Wall", face: Face::Street, load, g, wide: cl((len - 0.8) / n as f64 * 0.43, 0.85, 1.42), bare: false, tall: false };
            self.side(&s);
            self.before(&s, if south { self.ms } else { self.me } - if pav { OUT } else { 0.0 });
            if pav {
                self.cheeks(&p, len, ze, "Wall", GH);
                self.band(&p, "Trim", -0.14, len + 0.14, ze - 0.26, ze + 0.06, 0.14, "b");
                self.gable(&p, len, ze, ridge[1], "Wall", 2, false, 0.8);
                self.over(&p, len, ze, ridge[1], OUT - EAVE + ridge[0], 0.0);
            } else { self.cornice(&p, 0.0, len, ze, "Wall", [ends[0] && k == 0, ends[1] && last], true) }
        }
    }
    /// Where a front `l` long has pavilions: from, to, and whether it is one.
    fn pavilions(&self, l: f64) -> Vec<(f64, f64, bool)> {
        let (n, w) = (if l < 24.0 { 0 } else { rnd(l / 34.0).max(1) }, self.bay * 3.0 + 0.8);
        let mut parts = vec![];
        let mut u = 0.0;
        for i in 0..n { let c = l * (i as f64 + 0.5) / n as f64; parts.extend([(u, c - w / 2.0, false), (c - w / 2.0, c + w / 2.0, true)]); u = c + w / 2.0 }
        parts.push((u, l, false));
        parts
    }
    /// The two sides of a part that stands `OUT` before the wall, with its band of stone at `band`.
    fn cheeks(&mut self, p: &Pl, l: f64, z: f64, tone: &str, band: f64) {
        for c in [Pl::new(p.p(0.0, 0.0, -OUT), p.z, Z), Pl::new(p.p(l, 0.0, 0.0), mul(p.z, -1.0), Z)] {
            self.q(&c, tone, 0.0, OUT, 0.0, z, 0.0);
            if z > band && self.m.mid() { self.q(&c, "Trim", 0.0, OUT, band - 0.3, band, 0.16) }
        }
    }
    /// The gatehouse: a great stone arch with its iron gates shut, a stack of loading doors over it, a stepped gable with the
    /// hoist.
    fn gatehouse(&mut self, g: &Gate, run: f64) {
        let (f, ze, w, o) = (self.f, zf(self.f), g.w, g.o);
        let (pl, z, tone) = (Pl::wall([g.x, self.y0 - OUT], [1.0, 0.0]), zf(g.up), "WallC");
        if self.m.l == 2 { self.q(&pl, tone, 0.0, w, 0.0, z, 0.0) } else { self.cell(&pl, tone, 0.0, w, 0.0, z, &o, 0.6) }
        self.arch(&pl, &o, 0.42, true);
        for (a, b) in [(0.0, o.a()), (o.b(), w)] { // a stone foot, and a stone where the arch springs
            let i = if a == 0.0 { (b - 0.46, b) } else { (a, a + 0.46) };
            if self.m.near() { self.bx(&pl, "Trim", a, b, 0.08, 0.9, 0.0, 0.1, "bd"); self.bx(&pl, "Ring", i.0, i.1, o.zs - 0.32, o.zs, 0.0, 0.16, "b") } else { self.q(&pl, "Trim", a, b, 0.08, 0.9, 0.1) }
        }
        self.cheeks(&pl, w, ze, tone, z);
        self.shut(&pl, &o, -0.4, "Accent");
        let n = if w > 5.9 { 3 } else { 1 };
        let s = Side { pl, l: w, c0: 0.35, c1: 0.35, n, f0: g.up, f1: f, tone, face: Face::Street, load: vec![n / 2], g: vec![], wide: cl((w - 0.7) / n as f64 * 0.43, 0.85, 1.42), bare: false, tall: false };
        if f > g.up { self.band(&pl, "Trim", -0.16, w + 0.16, z - 0.30, z, 0.16, "bd"); self.side(&s) }
        let zr = ze + cl(w * 0.5, 3.2, 5.4);
        self.band(&pl, "Trim", -0.14, w + 0.14, ze - 0.26, ze + 0.06, 0.14, "b");
        self.gable(&pl, w, ze, zr, tone, 0, true, s.wide * 0.62);
        self.over(&pl, w, ze, zr, OUT - EAVE + run, (zr - ze) / 1.5);
    }
    /// A wall to the neighbours.
    fn rear(&mut self, pl: &Pl, l: f64) {
        let ze = zf(self.f);
        let n = rnd((l - 0.8) / self.bay).max(1);
        self.side(&Side { pl: *pl, l, c0: 0.4, c1: 0.4, n, f0: 0, f1: self.f, tone: "Wall", face: Face::Back, load: vec![], g: vec![G::Win; n], wide: cl((l - 0.8) / n as f64 * 0.43, 0.85, 1.42), bare: false, tall: false });
        self.cornice(pl, 0.0, l, ze, "Wall", [true; 2], true);
    }
    /// A slope of slates, its eave from a to b, its upper edge from d to c, with seams straight up it.
    fn slates(&mut self, a: V3, b: V3, c: V3, d: V3) {
        let on = |p: V3, q: V3, t: f64| add(p, mul(sub(q, p), t));
        let peak = { let t = sub(c, d); dot(t, t) < 1e-4 };
        for &(s, t, m) in if self.m.l == 2 { &SLATES[5..] } else { &SLATES[..5] } {
            let mut p = vec![on(a, d, s), on(b, c, s), on(b, c, t), on(a, d, t)];
            if peak && t == 1.0 { p.pop(); }
            self.m.poly(m, &p);
        }
        if !self.m.near() { return }
        let x = norm(sub(b, a));
        let up = { let v = sub(d, a); sub(v, mul(x, dot(v, x))) };
        let (l, h, p, q) = (dot(sub(b, a), x), dot(up, up).sqrt(), dot(sub(d, a), x), dot(sub(c, a), x));
        let pl = Pl::new(a, x, up);
        let n = rnd((l.max(q) - p.min(0.0)) / if self.lean { 3.0 } else { 1.5 }).max(2);
        for i in 1..n {
            let u = p.min(0.0) + (l.max(q) - p.min(0.0)) * i as f64 / n as f64;
            let v0 = if u < 0.0 { u / p * h } else if u > l { (u - l) / (q - l) * h } else { 0.0 };
            let v1 = if u < p { u / p * h } else if u > q { (l - u) / (l - q) * h } else { h };
            if v1 - v0 > 0.5 { self.bx(&pl, "RoofD", u - 0.045, u + 0.045, v0, v1, 0.0, 0.05, "btd") }
        }
    }
    /// a strip of lead over a ridge or a hip
    fn lead(&mut self, a: V3, b: V3) {
        let v = sub(b, a);
        let (l, y) = (dot(v, v).sqrt(), norm(v));
        if l < 0.3 || self.m.l == 2 { return }
        let x = norm(cross(y, Z));
        self.m.obox("RoofD", sub(add(a, mul(v, 0.5)), [0.0, 0.0, 0.05]), x, y, cross(x, y), 0.38, l, 0.15, "b");
    }
    /// The roof behind a gable: `run` in from its face, where it ends in a hip or (`hip` 0) against the ridge of the great
    /// roof. That one hides whatever lies lower.
    fn over(&mut self, p: &Pl, w: f64, ze: f64, zr: f64, run: f64, hip: f64) {
        let (c, t, b) = (w / 2.0, -0.4, -run - hip);
        let k = |u: f64, v: f64, h: f64| p.p(u, v, h);
        let (top, end) = (k(c, zr, t), k(c, zr, -run));
        self.slates(k(0.0, ze, b), k(0.0, ze, t), top, end);
        self.slates(k(w, ze, t), k(w, ze, b), end, top);
        self.lead(top, end);
        if hip > 0.0 { self.slates(k(w, ze, b), k(0.0, ze, b), end, end); self.lead(k(0.0, ze, b), end); self.lead(k(w, ze, b), end) }
    }
    /// The roof over the whole block: slates up from every eave, `run` in, to a ridge or to the edge of a flat deck.
    fn hipped(&mut self, o: [f64; 4], ze: f64, run: f64, zr: f64) {
        let ring = |by: f64, z: f64| [[o[0] - by, o[1] - by, z], [o[2] + by, o[1] - by, z], [o[2] + by, o[3] + by, z], [o[0] - by, o[3] + by, z]];
        let (e, t) = (ring(EAVE, ze), ring(EAVE - run, zr));
        let line = t[1][0] - t[0][0] < 0.02 || t[2][1] - t[1][1] < 0.02; // the upper edges meet in one ridge
        for k in 0..4 { let j = (k + 1) % 4; self.slates(e[k], e[j], t[j], t[k]); self.lead(e[k], t[k]); if !line || k < 2 { self.lead(t[k], t[j]) } }
        if !line { self.m.quad("Cobble", t[0], t[1], t[2], t[3]) }
    }
    /// Skylights in the outer slopes, clear of the gables and the hips.
    fn skylights(&mut self, o: [f64; 4], g: &Gate, ze: f64, run: f64, zr: f64) {
        let mut dice = self.luck(40);
        let clear = |l: f64, b: &Self| b.pavilions(l).into_iter().filter(|p| p.2).map(|p| (p.0, p.1)).collect::<Vec<_>>();
        let (a, b) = (g.x - o[0], g.x + g.w - o[0]);
        let mut south = vec![(a, b)];
        south.extend(clear(a, self)); south.extend(clear(o[2] - o[0] - b, self).iter().map(|p| (p.0 + b, p.1 + b)));
        let sides = [([o[0], o[1]], [1.0, 0.0], o[2] - o[0], south), ([o[2], o[1]], [0.0, 1.0], o[3] - o[1], clear(o[3] - o[1], self)), ([o[2], o[3]], [-1.0, 0.0], o[2] - o[0], vec![]), ([o[0], o[3]], [0.0, -1.0], o[3] - o[1], vec![])];
        for (p, d, l, taken) in sides {
            let w = Pl::wall(p, d);
            let sl = Pl::new(w.p(0.0, ze, EAVE), w.x, sub(w.p(0.0, zr, EAVE - run), w.p(0.0, ze, EAVE)));
            let (n, up) = (rnd(l / if self.lean { 5.0 } else { 3.2 }), run.hypot(zr - ze));
            for i in 0..n {
                let u = l * (i as f64 + 0.5) / n as f64;
                if dice.f() < 0.3 || u < run + 0.6 || u > l - run - 0.6 || taken.iter().any(|t| u > t.0 - 1.0 && u < t.1 + 1.0) { continue }
                self.skylight(&sl, u, up * 0.34, up * 0.68);
            }
        }
    }
    /// Low glass boxes in a line along the middle of a flat deck.
    fn deck_lights(&mut self, r: [f64; 4], z: f64) {
        let (a, b) = ([r[0], r[1]], if r[2] - r[0] > r[3] - r[1] { [r[2], r[1]] } else { [r[0], r[3]] });
        let n = rnd((b[0] - a[0] as f64).hypot(b[1] - a[1]) / 9.0);
        for i in 1..n { let t = i as f64 / n as f64; self.skylight(&Pl::new([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]), 0.0, -1.2, 1.2) }
    }
    /// The tank house: a brick shaft through the ridge, with the wooden water tank on it.
    fn tank_house(&mut self, x: f64, y: f64, ze: f64, zr: f64, r: f64) {
        let (k, z) = (r + 0.25, zr + 1.2);
        self.m.bx("WallB", x - k, y - k, ze, x + k, y + k, z, "bt");
        self.m.bx("Trim", x - k - 0.14, y - k - 0.14, z, x + k + 0.14, y + k + 0.14, z + 0.22, "b");
        self.tank(x, y, z + 0.22, r);
    }
    fn parapet(&mut self, pl: &Pl, l: f64, z: f64, h: f64, tone: &str) {
        let t = 0.34;
        self.q(pl, tone, 0.0, l, z, z + h, 0.0);
        self.f4(pl, tone, [l, z, -t], [0.0, z, -t], [0.0, z + h, -t], [l, z + h, -t]);
        self.f4(pl, tone, [0.0, z, -t], [0.0, z, 0.0], [0.0, z + h, 0.0], [0.0, z + h, -t]); self.f4(pl, tone, [l, z, 0.0], [l, z, -t], [l, z + h, -t], [l, z + h, 0.0]);
        self.lid(pl, "Trim", -0.1, l + 0.1, z + h, z + h + 0.2, -t - 0.08, 0.1, "");
    }
    fn skylight(&mut self, sl: &Pl, u: f64, v0: f64, v1: f64) {
        let w = 0.62;
        self.bx(sl, "Trim", u - w, u + w, v0, v1, 0.0, 0.16, "b");
        self.gl(sl, "Glass", &[[u - w + 0.13, v0 + 0.13], [u + w - 0.13, v0 + 0.13], [u + w - 0.13, v1 - 0.13], [u - w + 0.13, v1 - 0.13]], 0.18);
        self.bx(sl, "Trim", u - 0.05, u + 0.05, v0 + 0.13, v1 - 0.13, 0.16, 0.22, "b");
    }
    /// A flat roof made a garden: paving, green along the open edges, tables, a pergola.
    fn garden(&mut self, a: V2, b: V2, z: f64, seed: usize) {
        let (x0, y0, x1, y1) = (a[0].min(b[0]) + 0.36, a[1].min(b[1]) + 0.36, a[0].max(b[0]) - 0.36, a[1].max(b[1]) - 0.36);
        let (w, d) = (x1 - x0, y1 - y0);
        self.m.bx("Pave", x0 - 0.36, y0 - 0.36, z - 0.05, x1 + 0.36, y1 + 0.36, z + 0.03, "blrfk");
        let z = z + 0.03;
        if w < 0.9 || d < 0.9 { return }
        let mut dice = self.luck(60 + seed);
        let g = 0.62_f64.min(d * 0.3).min(w * 0.3);
        let s = Pl::wall([x0, y0], [1.0, 0.0]);
        self.hedge(&s, 0.0, w, -g, 0.0, z, 1.25);
        let e = Pl::wall([x1, y0], [0.0, 1.0]);
        if w > 3.0 { self.hedge(&e, g + 0.1, d, -g, 0.0, z, 1.25) }
        let (x1, y0) = (x1 - if w > 3.0 { g } else { 0.0 }, y0 + g);
        let (w, d) = (x1 - x0, y1 - y0);
        if w < 1.8 || d < 1.8 { return }
        // the pergola takes one end; tables the rest, a lawn the middle of a long one
        let long = w >= d;
        let l = w.max(d);
        let mut rest = [x0, y0, x1, y1];
        if l > 5.5 && w.min(d) > 2.2 {
            let k = (l * 0.4).clamp(2.6, 4.6);
            let r = if long { [x0 + 0.3, y0 + 0.3, x0 + k, y1 - 0.2] } else { [x0 + 0.2, y1 - k, x1 - 0.3, y1 - 0.3] };
            self.pergola(r, z);
            if long { rest[0] = x0 + k + 0.2 } else { rest[3] = y1 - k - 0.2 }
        }
        if l > 13.0 { let c = rest; let q = if long { [c[0] + 0.5, c[1] + 0.6, c[0] + (c[2] - c[0]) * 0.5, c[3] - 0.6] } else { [c[0] + 0.6, c[1] + (c[3] - c[1]) * 0.5, c[2] - 0.6, c[3] - 0.5] }; self.lawn(q, z); if long { rest[0] = q[2] + 0.3 } else { rest[3] = q[1] - 0.3 } }
        let (w, d) = (rest[2] - rest[0], rest[3] - rest[1]);
        let n = rnd(w.max(d) / 3.0).max(1);
        for i in 0..n { let t = (i as f64 + 0.5) / n as f64; let (x, y) = if w >= d { (rest[0] + w * t, (rest[1] + rest[3]) / 2.0 + dice.u(-0.2, 0.2)) } else { ((rest[0] + rest[2]) / 2.0 + dice.u(-0.2, 0.2), rest[1] + d * t) }; self.table(x, y, z, i % 3 != 2) }
    }
    fn lawn(&mut self, r: [f64; 4], z: f64) {
        self.m.bx("Trim", r[0], r[1], z, r[2], r[3], z + 0.34, "bt");
        for (x0, y0, x1, y1) in [(r[0], r[1], r[2], r[1] + 0.25), (r[0], r[3] - 0.25, r[2], r[3]), (r[0], r[1] + 0.25, r[0] + 0.25, r[3] - 0.25), (r[2] - 0.25, r[1] + 0.25, r[2], r[3] - 0.25)] { self.m.quad("Trim", [x0, y0, z + 0.34], [x1, y0, z + 0.34], [x1, y1, z + 0.34], [x0, y1, z + 0.34]) }
        self.m.quad("Green", [r[0] + 0.25, r[1] + 0.25, z + 0.33], [r[2] - 0.25, r[1] + 0.25, z + 0.33], [r[2] - 0.25, r[3] - 0.25, z + 0.33], [r[0] + 0.25, r[3] - 0.25, z + 0.33]);
        let (w, d) = (r[2] - r[0], r[3] - r[1]);
        let n = rnd(w.max(d) / if self.lean { 3.2 } else { 2.2 }).max(1);
        for i in 0..n { let t = (i as f64 + 0.5) / n as f64; let mut c = Dice::at([r[0] + t, r[1], z]); let (x, y) = if w >= d { (r[0] + w * t, r[1] + d * c.u(0.3, 0.7)) } else { (r[0] + w * c.u(0.3, 0.7), r[1] + d * t) }; let big = i % 2 == 0 && w.min(d) > 1.8; self.bush(x, y, z + 0.3, if big { 0.7 } else { 0.45 }, if big { 1.15 } else { 0.7 }, "Leaf") }
    }
    fn pergola(&mut self, r: [f64; 4], z: f64) {
        let (h, p) = (2.35, if self.m.near() { 0.09 } else { 0.11 });
        for x in [r[0], r[2]] { for y in [r[1], r[3]] { self.m.bx("Wood", x - p, y - p, z, x + p, y + p, z + h, "bt") } }
        for y in [r[1], r[3]] { self.m.bx("Wood", r[0] - 0.25, y - 0.08, z + h, r[2] + 0.25, y + 0.08, z + h + 0.2, "") }
        let n = rnd((r[2] - r[0]) / self.m.pick(0.5, 0.75, 1.3)).max(2);
        let k = self.m.pick(0.06, 0.11, 0.3);
        for i in 0..=n { let x = r[0] + (r[2] - r[0]) * i as f64 / n as f64; if self.m.l < 2 { self.m.bx("Wood", x - k, r[1] - 0.25, z + h + 0.2, x + k, r[3] + 0.25, z + h + 0.36, "") } else { self.m.quad("Wood", [x - k, r[1], z + h + 0.3], [x + k, r[1], z + h + 0.3], [x + k, r[3], z + h + 0.3], [x - k, r[3], z + h + 0.3]) } }
        if self.m.near() { self.table((r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0, z, false); for i in 0..3 { let y = r[1] + (r[3] - r[1]) * (0.2 + 0.3 * i as f64); self.bush(r[0] + 0.2, y, z + h + 0.3, 0.5, 0.35, "Leaf") } }
    }
    // ------------------------------------------------------------ SHAPE 3, a cornice, a corner tower and a garden
    fn corner(&mut self) {
        let (x0, y0, x1, y1, f) = (self.x0, self.y0, self.x1, self.y1, self.f);
        let (w, d, ze) = (x1 - x0, y1 - y0, zf(f));
        self.info.area = w * d * f as f64;
        let a = cl(w.min(d) * 0.155, 1.5, 3.0); // half across the tower's flats
        let out = 0.5;
        let (cx, cy) = (x1 + out - a, y0 - out + a);
        let cut = 1.4142 * a;
        let g = self.lot.ground;
        for k in 0..4 {
            let (p, q) = [([x0, y0], [x1 - cut, y0]), ([x1, y0 + cut], [x1, y1]), ([x1, y1], [x0, y1]), ([x0, y1], [x0, y0])][k];
            let l = (q[0] - p[0] as f64).hypot(q[1] - p[1]);
            let pl = Pl::wall(p, [(q[0] - p[0]) / l, (q[1] - p[1]) / l]);
            let back = k > 1;
            let (c0, c1) = match k { 0 => (0.5, 0.3), 1 => (0.3, 0.5), _ => (0.5, 0.5) };
            let n = rnd((l - c0 - c1) / (self.bay + 0.4)).max(1);
            let bay = (l - c0 - c1) / n as f64;
            let load = if k == 1 && n > 2 && f > 1 { vec![n / 2] } else { vec![] };
            let gs: Vec<G> = (0..n).map(|i| match (g, k) { (_, 2 | 3) => G::Win, (1, 0) => G::Dock, (1, _) => if load.contains(&i) { G::Gate } else { G::Win }, (2, _) => if k == 0 || i <= n / 2 { G::Shop(i % 2 == 0) } else { G::Win }, (_, 0) => G::Arcade, _ => if i <= n / 2 { G::Bistro } else { G::Win } }).collect();
            let s = Side { pl, l, c0, c1, n, f0: 0, f1: f, tone: "Wall", face: if back { Face::Back } else { Face::Street }, load, g: gs, wide: cl((bay - 0.62) * 0.48, 0.8, 1.5), bare: false, tall: f > 1 && !back };
            self.side(&s);
            if !back { self.before(&s, if k == 0 { self.ms } else { self.me }) }
            // brick piers from the first floor to the cornice, on the lines between the bays
            for i in 0..=n {
                let (u0, u1) = if i == 0 { (0.0, c0.max(0.3)) } else if i == n { (l - c1.max(0.3), l) } else { (s.u(i) - 0.25, s.u(i) + 0.25) };
                if f > 1 && !back { self.band(&pl, "WallC", u0, u1, GH, if i == 0 || i == n { ze + 0.1 } else { s.great(zf(f - 1)).zs }, PIER, "bdt");
                    if self.m.l == 2 && i == 0 { self.f4(&pl, "WallC", [0.0, GH, 0.0], [0.0, GH, PIER], [0.0, ze + 0.1, PIER], [0.0, ze + 0.1, 0.0]) }
                    if self.m.l == 2 && i == n { self.f4(&pl, "WallC", [l, GH, PIER], [l, GH, 0.0], [l, ze + 0.1, 0.0], [l, ze + 0.1, PIER]) } }
                else if f > 1 && (self.m.mid() || i > 0 && i < n) { self.band(&pl, "WallC", u0, u1, GH, ze - 0.44, 0.18, "bdt") }
                self.bx(&pl, "Trim", u0 - 0.06, u1 + 0.06, ze + 1.05, ze + 1.62, -0.5, 0.16, "d");
            }
            if f > 1 && !back { // it stands on the piers
                self.base = -PIER;
                self.cornice(&pl.to(0.0, 0.0, PIER), 0.0, l, ze + 0.1, "WallC", [true; 2], false);
                self.base = 0.0;
            } else { self.cornice(&pl, 0.0, l, ze + 0.1, "Wall", [true; 2], false) }
            self.parapet(&pl, l, ze + 0.1, 0.95, "Wall");
        }
        self.tower(cx, cy, a, ze);
        self.roof_garden(cx, cy, a, ze + 0.1);
    }
    /// Eight sides, a door in the one that looks at the corner, a lantern floor over the roofs, and a pointed slate roof.
    fn tower(&mut self, cx: f64, cy: f64, a: f64, ze: f64) {
        let f = self.f;
        let g = |a: f64| ngon(cx, cy, a / (PI / 8.0).cos(), 8, 0.5);
        let sd = 2.0 * a * (PI / 8.0).tan();
        let ring = g(a);
        // face k looks towards k * 45 degrees from the east; its wall runs counter-clockwise
        for k in 0..8usize {
            let (p, q) = (ring[(k + 7) % 8], ring[k]);
            let pl = Pl::wall(p, [(q[0] - p[0]) / sd, (q[1] - p[1]) / sd]);
            let street = matches!(k, 0 | 6 | 7);
            let gr = match (k, self.lot.ground) { (7, _) => G::Door, (_, 1) => G::Win, _ => G::Shop(false) };
            if street {
                let s = Side { pl, l: sd, c0: 0.14, c1: 0.14, n: 1, f0: 0, f1: f, tone: "Wall", face: Face::Street, load: vec![], g: vec![gr], wide: cl(sd * 0.46, 0.5, 1.2), bare: true, tall: false };
                self.side(&s);
                if k == 7 { self.board(&pl, sd / 2.0, 3.97, sd - 0.28, 0.44, 0.12, false) }
            } else { self.q(&pl, "Wall", 0.0, sd, if matches!(k, 1 | 5) { 0.0 } else { ze }, ze, 0.0); if matches!(k, 1 | 5) { self.band(&pl, "Trim", 0.0, sd, GH - 0.30, GH, 0.16, "bdlr") } }
        }
        let zb = ze + 1.35; // clear of the parapet
        let zt = ze + 1.5 * FL.max(3.2);
        self.eight(&g(a), "Wall", ze, zb - 0.3);
        self.eight_band(&g(a), &g(a + 0.16), "Trim", zb - 0.3, zb);
        for k in 0..8usize {
            let (p, q) = (ring[(k + 7) % 8], ring[k]);
            let pl = Pl::wall(p, [(q[0] - p[0]) / sd, (q[1] - p[1]) / sd]);
            let r = cl(sd * 0.27, 0.32, 0.72);
            let o = Op::round(sd / 2.0, r, zb + 0.35, zt - 0.62);
            if self.m.l == 2 { self.q(&pl, "Wall", 0.0, sd, zb, zt, 0.0); self.gl(&pl, "Glass", &[[o.a(), o.zb], [o.b(), o.zb], [o.b(), o.zs + 0.6 * r], [o.a(), o.zs + 0.6 * r]], 0.08); self.q(&pl, "Ring", o.a() - 0.1, o.b() + 0.1, o.zs + 0.6 * r, o.top() + 0.25, 0.06); continue }
            self.cell(&pl, "Wall", 0.0, sd, zb, zt, &o, 0.3);
            self.sash(&pl, &o, -0.24, 2, 2); self.arch(&pl, &o, RING, true);
        }
        self.eight_band(&g(a), &g(a + 0.22), "Wall", zt - 0.05, zt + 0.2); self.eight_band(&g(a + 0.2), &g(a + 0.42), "Trim", zt + 0.2, zt + 0.46);
        // the spire: a short flare, then steep, in bands of two slates
        let (z0, h, r) = (zt + 0.46, a * 3.6, a + 0.36);
        let at_h = |t: f64| r * (1.0 - t) * if t < 0.16 { 1.0 - t * 0.5 } else { 0.92 };
        let steps: &[(f64, f64, &str)] = if self.m.l == 2 { &[(0.0, 0.16, "RoofM"), (0.16, 0.985, "RoofM")] } else { &[(0.0, 0.16, "Roof"), (0.16, 0.34, "Roof"), (0.34, 0.43, "RoofB"), (0.43, 0.6, "Roof"), (0.6, 0.69, "RoofB"), (0.69, 0.985, "Roof")] };
        for (p, q, m) in steps { self.m.loft(m, &g(at_h(*p)), &g(at_h(*q)), z0 + h * p, z0 + h * q) }
        let top = z0 + h * 0.985;
        self.m.prism("Metal", &ngon(cx, cy, 0.16, 6, 0.0), top - 0.25, top + 0.25, Some("Metal"), None);
        self.m.bx("Metal", cx - 0.04, cy - 0.04, top + 0.2, cx + 0.04, cy + 0.04, top + 1.5, "b");
        if self.m.near() { self.stack("Trim", &[[0.02, top + 0.55], [0.17, top + 0.72], [0.02, top + 0.9]], 6, cx, cy, 0.0); let f = Pl::wall([cx, cy], [0.8, 0.6]); self.bx(&f, "Accent", -0.45, 0.5, top + 1.15, top + 1.4, -0.02, 0.02, "") }
        // little gabled lights on the four faces between the walls' lines
        if self.m.mid() { for k in [0usize, 2, 4, 6] {
            let t = k as f64 * PI / 4.0;
            let o = [cx + t.cos() * (a + 0.02), cy + t.sin() * (a + 0.02)];
            let pl = Pl::wall(o, [-t.sin(), t.cos()]);
            let (k, zb, hh, up) = (cl(a * 0.2, 0.32, 0.55), z0 + 0.12 * h * 0.5, cl(a * 0.36, 0.6, 1.1), cl(a * 0.24, 0.4, 0.7));
            let deep = a * 0.62;
            self.q(&pl, "Trim", -k, k, zb, zb + hh, 0.0); self.poly(&pl, "Trim", &[[-k, zb + hh], [k, zb + hh], [0.0, zb + hh + up]], 0.0);
            self.gl(&pl, "Glass", &[[-k + 0.12, zb + 0.15], [k - 0.12, zb + 0.15], [k - 0.12, zb + hh], [-k + 0.12, zb + hh]], 0.03);
            self.f4(&pl, "RoofD", [-k, zb, -deep], [-k, zb, 0.0], [-k, zb + hh, 0.0], [-k, zb + hh, -deep]); self.f4(&pl, "RoofD", [k, zb, 0.0], [k, zb, -deep], [k, zb + hh, -deep], [k, zb + hh, 0.0]);
            let (e, y) = (k + 0.1, zb + hh - 0.1 * up / k);
            self.f4(&pl, "RoofB", [0.0, zb + hh + up, -deep], [-e, y, -deep], [-e, y, 0.12], [0.0, zb + hh + up, 0.12]); self.f4(&pl, "RoofB", [0.0, zb + hh + up, 0.12], [e, y, 0.12], [e, y, -deep], [0.0, zb + hh + up, -deep]);
        } }
    }
    fn eight(&mut self, p: &[V2], m: &str, z0: f64, z1: f64) { self.m.loft(m, p, p, z0, z1) }
    /// a course that stands out round the tower: under it, its face, its top
    fn eight_band(&mut self, a: &[V2], b: &[V2], m: &str, z0: f64, z1: f64) {
        self.m.loft(m, b, b, z0, z1);
        self.m.loft(m, a, b, z0, z0 + 1e-3);
        self.m.loft(m, b, a, z1 - 1e-3, z1);
    }
    /// The flat roof: a strip along the back with the water tank and the glasshouse; before it a free tray for the game's own
    /// rooftops if it is large enough, else a garden; and green round the foot of the tower.
    fn roof_garden(&mut self, cx: f64, cy: f64, a: f64, z: f64) {
        let e = 0.36;
        let (x0, y0, x1, y1) = (self.x0 + e, self.y0 + e, self.x1 - e, self.y1 - e);
        self.m.bx("Pave", x0, y0, z - 0.1, x1, y1, z + 0.02, "blrfk");
        let zr = z + 0.02;
        let (tn, tw) = (cy + a + 0.35, cx - a - 0.35); // the tower's north and west sides
        let (w, d) = (x1 - x0, y1 - y0);
        let sd = if d > 9.5 { 4.7 } else { (d * 0.42).max(2.9) };
        let ys = y1 - sd;
        // the strip: tank west, glasshouse east
        let r = cl(sd.min(w * 0.4) * 0.33, 0.85, 1.45);
        self.tank(x0 + r + 0.75, y1 - sd * 0.5, zr, r);
        let gx = x0 + 2.0 * r + 2.2;
        let gw = (x1 - 0.5 - gx).min(7.5);
        if gw > 2.2 { self.glasshouse(x1 - 0.5 - gw, ys + 0.45, x1 - 0.5, y1 - 0.55, zr) }
        if x1 - 0.5 - gw - gx > 2.6 { let b = x1 - 0.5 - gw - 0.6; let k = ((b - gx) * 0.5).min(3.0); self.hut(b - k, y1 - 3.0, b, y1 - 0.3, zr); if b - k - gx > 2.0 { self.lawn([gx + 0.2, ys + 0.9, b - k - 0.5, y1 - 0.6], zr) } }
        // the rest
        let t1 = Tray { x0, y0: tn, x1, y1: ys, z: zr };
        let t2 = Tray { x0, y0, x1: tw, y1: ys, z: zr };
        let fits = |t: &Tray| t.x1 - t.x0 >= 9.0 && t.y1 - t.y0 >= 9.0;
        let (f1, f2) = (fits(&t1), fits(&t2));
        if f1 && (!f2 || t1.area() >= t2.area()) {
            self.info.trays.push(t1);
            self.beds([x0, y0, tw, tn - 0.3], zr);
        } else if f2 {
            self.info.trays.push(t2);
            self.beds([tw + 0.3, tn, x1, ys], zr);
        } else {
            // a garden of its own, in an L round the tower
            let (l1, l2) = ((tw - x0).min(ys - y0), (ys - tn).min(x1 - x0));
            if l1 >= l2 { self.garden([x0 - e, y0 - e], [tw + e, ys + e], z - 0.01, 9); self.beds([tw + 0.3, tn, x1, ys], zr) } else { self.garden([x0 - e, tn - e], [x1 + e, ys + e], z - 0.01, 9); self.beds([x0, y0, tw, tn - 0.3], zr) }
        }
    }
    /// raised beds that fill a leftover strip, with a path between them
    fn beds(&mut self, r: [f64; 4], z: f64) {
        let (w, d) = (r[2] - r[0], r[3] - r[1]);
        if w < 1.0 || d < 1.0 { return }
        let k = 0.35;
        let n = rnd(w.max(d) / 4.2).max(1);
        for i in 0..n {
            let (t0, t1) = (i as f64 / n as f64, (i + 1) as f64 / n as f64);
            let q = if w >= d { [r[0] + w * t0 + k, r[1] + k, r[0] + w * t1 - k, r[3] - k] } else { [r[0] + k, r[1] + d * t0 + k, r[2] - k, r[1] + d * t1 - k] };
            if q[2] - q[0] > 0.7 && q[3] - q[1] > 0.7 { self.lawn(q, z) }
        }
    }
    fn tank(&mut self, x: f64, y: f64, z: f64, r: f64) {
        let (n, leg, h) = (self.m.pick(14, 9, 6), 1.9, r * 1.75);
        for (p, q) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] { let k = r * 0.68; let w = 0.11; self.m.bx("Metal", x + p * k - w, y + q * k - w, z, x + p * k + w, y + q * k + w, z + leg, "bt") }
        self.m.bx("Metal", x - r, y - r, z + leg, x + r, y + r, z + leg + 0.2, "");
        if self.m.near() { let k = r * 0.68; for (d, o) in [([1.0, 0.0], [0.0, -k]), ([1.0, 0.0], [0.0, k]), ([0.0, 1.0], [-k, 0.0]), ([0.0, 1.0], [k, 0.0])] { let pl = Pl::wall([x + o[0], y + o[1]], d); for s in [-1.0, 1.0] { for (h, back) in [(0.03, false), (-0.03, true)] { let mut p = vec![[-k * s, z + 0.1], [-k * s + 0.09, z + 0.1], [k * s, z + leg - 0.1], [k * s - 0.09, z + leg - 0.1]]; if back { p.reverse() } self.poly(&pl, "Metal", &p, h) } } } }
        let g = |r: f64| ngon(x, y, r, n, 0.0);
        let z0 = z + leg + 0.2;
        self.m.loft("Wood", &g(r), &g(r * 0.95), z0, z0 + h);
        if self.m.near() { for i in 0..4 { let q = z0 + h * (0.1 + 0.25 * i as f64); self.m.loft("Metal", &g(r + 0.025), &g(r + 0.025), q, q + 0.08) } }
        let e = g(r + 0.14);
        for i in 0..n { let j = (i + 1) % n; self.m.poly("Roof", &[at(e[i], z0 + h - 0.05), at(e[j], z0 + h - 0.05), [x, y, z0 + h + r * 0.75]]) }
    }
    /// A glasshouse on a brick foot, green inside.
    fn glasshouse(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        let (h0, h1, up) = (0.55, 2.0, cl((y1 - y0) * 0.32, 0.6, 1.3));
        let ym = (y0 + y1) / 2.0;
        self.m.bx("WallB", x0, y0, z, x1, y1, z + h0, "bt"); self.m.bx("Trim", x0 - 0.06, y0 - 0.06, z + h0, x1 + 0.06, y1 + 0.06, z + h0 + 0.1, "b");
        let (za, zb, zr) = (z + h0 + 0.1, z + h1, z + h1 + up);
        for (a, b) in [([x0, y0], [x1, y0]), ([x1, y0], [x1, y1]), ([x1, y1], [x0, y1]), ([x0, y1], [x0, y0])] {
            let l = (b[0] - a[0] as f64).hypot(b[1] - a[1]);
            let pl = Pl::wall(a, [(b[0] - a[0]) / l, (b[1] - a[1]) / l]);
            let end = pl.x[1].abs() > 0.5;
            let mut p = vec![[0.0, za], [l, za], [l, zb]];
            if end { p.push([l / 2.0, zr]) }
            p.push([0.0, zb]);
            self.gl(&pl, "House", &p, 0.0);
            let n = rnd(l / 0.95).max(2);
            if self.m.mid() {
                for i in 0..=n { let u = (l * i as f64 / n as f64).clamp(0.05, l - 0.05); let t = if end { zb + up * (1.0 - (2.0 * u / l - 1.0).abs()) - 0.04 } else { zb }; if self.m.near() { self.bx(&pl, "Ring", u - 0.05, u + 0.05, za, t, 0.0, 0.05, "bd") } else { self.q(&pl, "Ring", u - 0.06, u + 0.06, za, t, 0.05) } }
                if self.m.near() { self.bx(&pl, "Ring", -0.05, l + 0.05, zb - 0.06, zb + 0.06, 0.0, 0.08, "b") } else { self.q(&pl, "Ring", -0.05, l + 0.05, zb - 0.07, zb + 0.08, 0.08) }
            }
        }
        for s in [-1.0, 1.0] {
            let e = if s < 0.0 { y0 } else { y1 };
            let o = [if s < 0.0 { x0 } else { x1 }, e, zb];
            let pl = Pl::new(o, [-s, 0.0, 0.0], sub([o[0], ym, zr], o));
            let (l, v) = (x1 - x0, (zr - zb).hypot(ym - y0));
            self.gl(&pl, "House", &[[0.0, 0.0], [l, 0.0], [l, v], [0.0, v]], 0.0);
            let n = rnd(l / 0.95).max(2);
            for i in 0..=n { let k = self.m.pick(0.05, 0.08, 0.14); let u = (l * i as f64 / n as f64).clamp(k, l - k); if self.m.l == 2 { if i % 2 == 0 { self.q(&pl, "Ring", u - k, u + k, 0.0, v, 0.04) } } else { self.q(&pl, "Ring", u - k, u + k, 0.0, v, 0.05); if self.m.near() { self.bx(&pl, "Ring", u - k, u + k, 0.0, v, 0.0, 0.05, "fbtd") } } }
        }
        self.m.bx("Ring", x0 - 0.05, ym - 0.09, zr - 0.05, x1 + 0.05, ym + 0.09, zr + 0.12, "b");
        if self.m.near() { let pl = Pl::wall([x0, y0], [1.0, 0.0]); let c = (x1 - x0) / 2.0; self.bx(&pl, "Accent", c - 0.45, c + 0.45, z, z + 1.95, 0.0, 0.09, "bd"); self.gl(&pl, "House", &[[c - 0.33, z + 0.8], [c + 0.33, z + 0.8], [c + 0.33, z + 1.8], [c - 0.33, z + 1.8]], 0.1) }
    }
    /// the head of the stair, brick under a pitched roof
    fn hut(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        self.m.bx("Wall", x0, y0, z, x1, y1, z + 2.4, "bt");
        let pl = Pl::wall([x0, y0], [1.0, 0.0]);
        let c = (x1 - x0) / 2.0;
        self.bx(&pl, "Accent", c - 0.5, c + 0.5, z, z + 2.05, 0.0, 0.08, "bd");
        let r = Roof { pl: Pl::new([(x0 + x1) / 2.0, y0 - 0.15, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]), u0: -c - 0.15, u1: c + 0.15, um: 0.0, len: y1 - y0 + 0.3, ze: z + 2.35, z0: z + 2.35, zr: z + 2.35 + c * 0.8 };
        self.roof(&r, None, None);
        for (p, k) in [(Pl::wall([x0, y0], [1.0, 0.0]), 0.15), (Pl::wall([x1, y1], [-1.0, 0.0]), 0.15)] { self.poly(&p, "Wall", &[[-k, z + 2.35], [2.0 * c + k, z + 2.35], [c, z + 2.35 + c * 0.8]], 0.12) }
    }
}
