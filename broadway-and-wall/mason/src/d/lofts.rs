//! WAREHOUSE LOFTS, after Empire Stores, Brooklyn (1885), and the Puck Building, New York (1886): heavy brick walls with
//! rows of arched openings, iron shutters folded back beside them, loading doors stacked under a hoist beam. The roof is
//! what the player sees most, so each shape is a roof: a row of steep gables, low roofs round a yard, or a garden behind
//! a cornice with a pointed corner tower. One bay carries everything: a window with its two shutters just fills it.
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
enum Face { Street, Yard, Back }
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
    /// which row of houses is being drawn
    row: usize,
    /// how far behind its own plane a cornice starts (where it stands on piers)
    base: f64 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    for s in ["Green", "Leaf", "Bloom"] { m.soft.push(s.into()) }
    let (w, d) = (lot.w, lot.d);
    // pavement of its own: wide on the south for a dock, tables or shop goods, narrow on the east, a strip behind
    let (s, e) = (cl(d * 0.085, 0.95, 2.05), cl(w * 0.06, 0.65, 1.15));
    let mut b = B { m, info: Info::default(), ways: vec![], lot, f: lot.floors.max(1) as usize, x0: -w / 2.0 + 0.5, y0: -d / 2.0 + s, x1: w / 2.0 - e, y1: d / 2.0 - 0.5, ms: s - 0.15, me: e - 0.12, lean: (w + d) / 1.5 * lot.floors as f64 > 215.0 || w * d > 2100.0, bay: if (w + d) * lot.floors as f64 > 480.0 { 3.75 } else { 2.85 }, row: 0, base: 0.0 };
    b.m.bx("Pave", -w / 2.0, -d / 2.0, 0.0, w / 2.0, d / 2.0, 0.08, "b");
    match lot.shape { 1 => b.gables(), 2 => b.yard(), _ => b.corner() }
    b.ways.sort_by(|p, q| (p.0, p.1[1]).partial_cmp(&(q.0, q.1[1])).unwrap()); // the main one first, from the south street on
    b.info.doors = b.ways.iter().map(|w| w.1).collect();
    b.info.pave = 0.08;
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
        let arc = o.arc(0.0, self.segs());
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
    fn segs(&self) -> usize { self.m.pick(if self.lean { 4 } else { 6 }, if self.lean { 3 } else { 4 }, 3) }
    /// The pale stone arch with its keystone, `by` wide.
    fn arch(&mut self, pl: &Pl, o: &Op, by: f64, key: bool) {
        let (n, h, edge) = (self.segs(), 0.07, self.m.near() && !self.lean);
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
        self.gl(pl, "Glass", &o.ring(0.0, self.segs()), h);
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
        self.poly(pl, mat, &o.ring(0.0, self.segs()), h);
        if !self.m.near() { return }
        self.bx(pl, "AccentB", o.c - 0.035, o.c + 0.035, o.zb, o.top(), h, h + 0.05, "btd");
        for t in [0.12, 0.55, 0.94] { let z = o.zb + (o.zs - o.zb) * t; self.bx(pl, "AccentB", o.a(), o.b(), z - 0.05, z + 0.05, h, h + 0.04, "blr") }
    }
    /// An arch of dark brick, flush with the wall: the quiet one, for the middle floors and the backs.
    fn arch_brick(&mut self, pl: &Pl, o: &Op) {
        if !self.m.near() { return }
        let n = if self.lean { 3 } else { self.segs() };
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
        let arc = big.arc(0.0, self.segs());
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
    /// One storey of a stack of loading doors, between two bands of stone that run up the whole wall.
    #[allow(clippy::too_many_arguments)]
    fn loading(&mut self, s: &Side, i: usize, z0: f64, z1: f64, dice: &mut Dice) {
        let pl = s.pl;
        let r = s.wide * 0.62;
        let o = Op { c: s.mid(i), r, zb: z0 + 0.1, zs: z0 + 2.5, rise: 0.24 };
        self.cell(&pl, s.tone, s.u(i), s.u(i + 1), z0, z1, &o, DEEP);
        for u in [o.a() - 0.3, o.b()] { if self.m.near() { self.bx(&pl, "Trim", u, u + 0.3, z0, z1, 0.0, 0.10, "btd") } else { self.q(&pl, "Trim", u, u + 0.3, z0, z1, 0.10) } }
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
            G::Arcade => if !self.m.near() { self.poly(&pl, "Shade", &o.ring(0.0, self.segs()), if self.m.l == 2 { 0.09 } else { -0.6 }) }, // (its room: `arcade`)
        }
    }
    /// An open doorway: a dim room behind it with its floor, and something stacked in it.
    fn dark(&mut self, pl: &Pl, o: &Op, deep: f64) {
        if !self.m.near() { self.poly(pl, "Shade", &o.ring(0.0, self.segs()), if self.m.l == 2 { 0.09 } else { -DEEP }); return }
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
        self.gl(pl, "Shop", &o.ring(0.0, self.segs()), h);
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
        self.gl(pl, "Shop", &o.ring(0.0, self.segs()), h);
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
                _ => { let p = pl.p(u + 0.35, 0.0, 0.75); self.cart(p, &pl) }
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
        let f = Pl { o: [p[0], p[1], DOCK], ..*pl };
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
    // ------------------------------------------------------------ SHAPE 1, a row of deep houses
    /// One row of houses; on a deep lot two, with a garden between them on a lower part that ties them together.
    fn gables(&mut self) {
        let (y0, y1, f) = (self.y0, self.y1, self.f);
        if y1 - y0 < 33.0 || f < 2 { return self.gable_row(0, 0, 0) }
        let (g, fl) = (cl((y1 - y0) * 0.15, 5.6, 9.0), f - if f > 4 { 2 } else { 1 });
        let (ya, yb) = ((y0 + y1 - g) / 2.0, (y0 + y1 + g) / 2.0);
        self.y1 = ya; self.gable_row(0, 0, fl);
        (self.y0, self.y1) = (yb, y1); self.gable_row(1, fl, 0);
        (self.y0, self.y1) = (y0, y1);
        // the part between them, a step in from both fronts
        let (x0, x1, z) = (self.x0 + 0.45, self.x1 - 0.45, zf(fl));
        self.info.area += (x1 - x0) * g * fl as f64;
        for (pl, back) in [(Pl::wall([x1, ya], [0.0, 1.0]), false), (Pl::wall([x0, yb], [0.0, -1.0]), true)] {
            let n = rnd((g - 0.8) / self.bay).max(1);
            let what = match self.lot.ground { _ if back => G::Win, 1 => G::Gate, _ => G::Door };
            let s = Side { pl, l: g, c0: 0.4, c1: 0.4, n, f0: 0, f1: fl, tone: "WallB", face: if back { Face::Back } else { Face::Street }, load: vec![], g: (0..n).map(|i| if i == 0 { what } else { G::Win }).collect(), wide: cl((g - 0.8) / n as f64 * 0.43, 0.85, 1.42), bare: false, tall: false };
            self.side(&s);
            if !back { self.before(&s, self.me) }
            self.cornice(&pl, 0.0, g, z - 0.02, "WallB", [false; 2], false); self.parapet(&pl, g, z, 0.95, "WallB");
        }
        self.garden([x0, ya], [x1, yb], z, 11);
        // the ends of the two rows' walls that show beside it
        for (x, k) in [(self.x0, 0.45), (self.x1 - 0.45, 0.45)] { for (pl, l) in [(Pl::wall([x + k, ya], [-1.0, 0.0]), k), (Pl::wall([x, yb], [1.0, 0.0]), k)] { self.q(&pl, "Wall", 0.0, l, 0.0, z, 0.0) } }
    }
    /// `row`: 0 the one on the street. `fs`, `fn_`: the floor its south and its north wall start at, where something stands before them.
    fn gable_row(&mut self, row: usize, fs: usize, fn_: usize) {
        self.row = row;
        let (x0, y0, x1, y1, f) = (self.x0, self.y0, self.x1, self.y1, self.f);
        let (w, d, ze) = (x1 - x0, y1 - y0, zf(f));
        let mut n = rnd(w / 7.4).max(1);
        while n > 1 && w / (n as f64) < 6.3 { n -= 1 }
        let hw = w / n as f64;
        let nb = if hw < 9.4 { 3 } else { 5 };
        let ny = rnd(d / (self.bay + 0.1)).max(2);
        self.info.area += w * d * f as f64;
        let tones = ["Wall", "WallB", "WallC"];
        let t0 = self.luck(1).n(3);
        let rise = cl(hw * 0.5, 2.9, 5.4);
        let round = self.luck(2).f();
        for i in 0..n {
            let (a, b) = (x0 + hw * i as f64, x0 + hw * (i + 1) as f64);
            let tone = tones[if n == 1 { 0 } else { (t0 + i * 2) % 3 }];
            let style = u8::from(if n < 3 { round < 0.35 } else { (i == n / 2) != (round < 0.4) });
            for back in [false, true] {
                let pl = if back { Pl::wall([b, y1], [-1.0, 0.0]) } else { Pl::wall([a, y0], [1.0, 0.0]) };
                let bay = (hw - 0.6) / nb as f64;
                let s = Side { pl, l: hw, c0: 0.3, c1: 0.3, n: nb, f0: if back { fn_ } else { fs }, f1: f, tone, face: if back { Face::Back } else { Face::Street }, load: if back { vec![] } else { vec![nb / 2] }, g: if back { vec![G::Win; nb] } else { self.front(nb, i, n) }, wide: cl(bay * 0.44, 0.85, 1.42), bare: false, tall: false };
                self.side(&s);
                if !back && row == 0 { self.before(&s, self.ms) }
                self.gable(&pl, hw, ze, ze + rise, tone, style, !back && row == 0, s.wide * 0.62);
            }
            // the roof between its two gables; the outer eaves lie on the cornice, the inner ones against a party wall
            let r = Roof { pl: Pl::new([(a + b) / 2.0, y0 + 0.45, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]), u0: -hw / 2.0 - if i == 0 { EAVE } else { 0.0 }, u1: hw / 2.0 + if i == n - 1 { EAVE } else { 0.0 }, um: 0.0, len: d - 0.9, ze, z0: ze, zr: ze + rise };
            self.house_roof(&r, i, n, tone);
        }
        for (pl, tone) in [(Pl::wall([x1, y0], [0.0, 1.0]), tones[if n == 1 { 0 } else { (t0 + (n - 1) * 2) % 3 }]), (Pl::wall([x0, y1], [0.0, -1.0]), tones[if n == 1 { 0 } else { t0 }])] {
            let back = pl.x[1] < 0.0;
            let bay = (d - 0.9) / ny as f64;
            let load = if back { None } else { self.lucam(ny) };
            let s = Side { pl, l: d, c0: 0.45, c1: 0.45, n: ny, f0: 0, f1: f, tone, face: if back { Face::Back } else { Face::Street }, load: load.into_iter().collect(), g: if back { vec![G::Win; ny] } else { self.flank(ny, load) }, wide: cl(bay * 0.43, 0.85, 1.42), bare: false, tall: false };
            self.side(&s);
            if !back { self.before(&s, self.me) }
            if let Some(k) = load { self.lucarne(&s, k, ze, rise / (hw / 2.0 + EAVE), rise) }
            self.cornice(&pl, 0.45, d - 0.45, ze, tone, [false; 2], true);
        }
        // party walls, and a brick pilaster on both fronts where one stands
        for i in 1..n { let x = x0 + hw * i as f64; for (a, b, k) in [(y0 - 0.16, y0, "bk"), (y1, y1 + 0.16, "bf")] { self.m.bx("WallB", x - 0.27, a, GH.max(zf(if k == "bk" { fs } else { fn_ })), x + 0.27, b, ze + 0.9, k); self.m.bx("Trim", x - 0.34, a - 0.06, ze + 0.9, x + 0.34, b + 0.06, ze + 1.1, k) } self.m.bx("Wall", x - 0.25, y0 + 0.4, ze, x + 0.25, y1 - 0.4, ze + 0.75, "bt"); self.m.bx("Trim", x - 0.33, y0 + 0.4, ze + 0.75, x + 0.33, y1 - 0.4, ze + 0.93, "b") }
    }
    /// Everything that stands on one house's roof: dormers over the wall's own bays, a vent along the ridge, chimneys, and on
    /// the east house a terrace cut into the slope.
    fn house_roof(&mut self, r: &Roof, i: usize, n: usize, tone: &str) {
        let (d, last) = (self.y1 - self.y0, i == n - 1);
        let ny = rnd(d / (self.bay + 0.1)).max(2);
        let bay = (d - 0.9) / ny as f64;
        let u = |k: f64| bay * k; // (the roof starts where the first bay does)
        let mut dice = self.luck(20 + i + self.row * 31);
        let mut taken: Vec<usize> = vec![];
        let mut cut = None;
        if last && ny >= 4 && r.um.abs() + r.u1 > 3.4 {
            let k = if self.cut_low(ny) { 1 } else { ny - 3 };
            cut = Some((u(k as f64), u(k as f64 + 2.0) - if self.lucam(ny) == Some(k + 2) { 0.5 } else { 0.0 }, 2.75)); // (clear of the gable beside it)
            taken.extend([k, k + 1]);
        }
        if last { if let Some(k) = self.lucam(ny) { taken.extend([k, k.saturating_sub(1), k + 1]) } }
        let tan = r.tan(true);
        let slant = (1.0 + tan * tan).sqrt();
        self.roof(r, cut.map(|c| (c.0, c.1, c.2 * slant)), None);
        if let Some((a, b, deep)) = cut { self.terrace(r, a, b, deep, tone) }
        for right in [true, false] {
            let out = if right { last } else { i == 0 };
            let (s, t) = (r.eave(right), r.tan(right));
            let from = usize::from(ny > 3 && dice.f() < 0.5);
            for k in (from..ny).step_by(2) {
                if right && taken.contains(&k) || !out && k % 4 != from { continue }
                if k == 0 && ny > 2 || (k + 1 == ny && ny > 2) { continue }
                let v = if right { u(k as f64 + 0.5) } else { u((ny - 1 - k) as f64 + 0.5) };
                self.dormer(&s, v, r.ze, t, if out { EAVE + 0.55 } else { 0.95 }, cl(bay * 0.55, 1.3, 1.8));
            }
        }
        // the vent: a louvred box along the middle of the ridge
        let (a, b) = (r.len * 0.5 - (r.len * 0.18).max(1.3), r.len * 0.5 + (r.len * 0.18).max(1.3));
        self.vent(&r.pl.to(r.um, 0.0, 0.0), a, b, r.zr - 0.55, r.zr + 0.55, 0.62);
        // chimneys on the party wall, or through the west slope
        let x = if i == 0 { r.u0 + EAVE + 0.55 } else { r.u0 };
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
    fn tree(&mut self, x: f64, y: f64, z: f64, h: f64, r: f64) {
        if self.m.mid() { self.stack("Wood", &[[0.14, z], [0.10, z + h * 0.5]], self.m.pick(6, 4, 3), x, y, 0.0) }
        let t = x + y;
        if self.m.l == 2 { self.stack("Leaf", &[[r * 0.5, z + h * 0.36], [r, z + h * 0.62], [r * 0.3, z + h]], 5, x, y, t); return }
        // a crown of several heads, the tallest in the middle, the lower ones round it and a little darker
        let (n, k) = (self.m.pick(if self.lean { 6 } else { 8 }, 5, 5), if self.lean { 3 } else { 5 });
        let mut head = |m: &str, x: f64, y: f64, k: f64, up: f64, r: f64, t: f64| { let (a, b) = (z + h * k, z + h * up); let v = b - a; self.stack(m, &[[r * 0.5, a], [r * 0.96, a + v * 0.28], [r, a + v * 0.52], [r * 0.76, a + v * 0.82], [r * 0.32, b]], n, x, y, t) };
        head("Leaf", x, y, 0.38, 0.95, r * 0.8, t);
        if h < 4.0 { return }
        for i in 0..k { let a = t + 2.0 * PI * i as f64 / k as f64; let q = [0.0, 0.10, 0.04, 0.13, 0.07][i]; head(if i % 2 == 0 { "Green" } else { "Leaf" }, x + a.cos() * r * 0.55, y + a.sin() * r * 0.55, 0.32 + q, 0.68 + q, r * 0.52, a) }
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
    /// what the bays of one house hold on the south front, and those of the whole east front
    fn front(&self, nb: usize, i: usize, n: usize) -> Vec<G> {
        let mut g: Vec<G> = match self.lot.ground { 1 => vec![G::Dock; nb], 2 => (0..nb).map(|k| G::Shop((k + i) % 2 == 0)).collect(), _ => vec![G::Arcade; nb] };
        if self.lot.ground == 1 && i == n - 1 { g[nb - 1] = G::Door }
        if self.lot.ground == 2 && i == n / 2 { g[nb / 2] = G::Door; for k in [nb / 2 - 1, nb / 2 + 1] { g[k] = G::Shop(true) } }
        g
    }
    fn flank(&self, ny: usize, load: Option<usize>) -> Vec<G> {
        let near = (ny / 2).clamp(1, 4);
        let mut g: Vec<G> = (0..ny).map(|k| match self.lot.ground { 1 => G::Win, 2 if k < near => G::Shop(k % 2 == 0), 3 if k < near => G::Bistro, _ => G::Win }).collect();
        if let Some(k) = load { g[k] = if self.lot.ground == 1 { G::Gate } else { G::Door } } else if self.lot.ground != 1 { g[near.min(ny - 1)] = G::Door }
        g
    }
    /// Which bay of the east front has a stack of loading doors and a gable of its own.
    fn lucam(&self, ny: usize) -> Option<usize> { if ny < 5 { None } else if self.cut_low(ny) { Some(if ny > 7 { ny - 3 } else { ny - 2 }) } else { Some(if ny > 7 { 2 } else { 1 }) } }
    /// the terrace lies towards the street corner (or else towards the back)
    fn cut_low(&self, ny: usize) -> bool { ny < 6 || (self.luck(5).f() < 0.6) != (self.row == 1) }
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
            let mid = cl(hw * 0.24, 0.75, 1.2);
            let k = rnd((hw - mid) / 0.85).max(2);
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
        let arc = o.arc(0.0, self.segs());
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
            let far = self.m.l == 2;
            let bands: &[(f64, f64, &str)] = if far { &[(0.0, 1.0, "RoofM")] } else { &[(0.0, 0.14, "Roof"), (0.14, 0.24, "RoofB"), (0.24, 0.56, "Roof"), (0.56, 0.66, "RoofB"), (0.66, 1.0, "Roof")] };
            for &(a, b, m) in bands {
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
    // ------------------------------------------------------------ SHAPE 2, wings round a yard
    /// Everything is laid out for a yard open to the east: p runs from the back wing (p0) out, q from the low wing (q0) to
    /// the tall one. A lot wider than deep has it turned over, so the yard opens south and the low wing lies east.
    fn yard(&mut self) {
        let (w, d, f) = (self.x1 - self.x0, self.y1 - self.y0, self.f);
        let turn = w > d * 1.08;
        let at = |p: f64, q: f64| -> V2 { if turn { [-q, -p] } else { [p, q] } };
        let (p0, p1, q0, q1) = if turn { (-self.y1, -self.y0, -self.x1, -self.x0) } else { (self.x0, self.x1, self.y0, self.y1) };
        let (np, nq) = (rnd((p1 - p0) / 2.95).max(2), rnd((q1 - q0) / 2.95).max(2));
        let (sp, sq) = ((p1 - p0) / np as f64, (q1 - q0) / nq as f64);
        let u = np >= 4 && nq >= 6;
        // bays of the back wing, the low wing and the tall wing
        let (kp, kl, kh) = if u { (cl(rnd(np as f64 * 0.38) as f64, 2.0, 4.0) as usize, cl(rnd(nq as f64 * 0.28) as f64, 2.0, 4.0) as usize, cl(rnd(nq as f64 * 0.28) as f64, 2.0, 4.0) as usize) } else { ((np - rnd(np as f64 * 0.42).max(1)).max(1), cl(rnd(nq as f64 * 0.45) as f64, 1.0, 3.0) as usize, 0) };
        let (ps, ql, qn) = (p0 + sp * kp as f64, q0 + sq * kl as f64, if u { q1 - sq * kh as f64 } else { q0 + sq * kl as f64 });
        // the wing towards the player stays low enough for the yard behind it to be seen
        let mut fl = f;
        if u { while fl > 1 && fl > f - f / 2 && (zf(fl) + 1.0) * if turn { 0.40 } else { 0.48 } > 0.5 * (qn - ql) { fl -= 1 } }
        if fl == f && f > 1 { fl = f - 1 }
        let (ze, zl) = (zf(f), zf(fl));
        // what stands at a place: nothing, the low wing, the tall ones
        let part = |x: f64, y: f64| {
            let (p, q) = if turn { (-y, -x) } else { (x, y) };
            if p < p0 || p > p1 || q < q0 || q > q1 { 0 } else if u { if p < ps || q > qn { 2 } else { u8::from(q < ql) } } else if q > qn { 2 } else { u8::from(p < ps) }
        };
        let yard = (p1 - ps) * (qn - if u { ql } else { q0 });
        let low = if u { (p1 - ps) * (ql - q0) } else { (ps - p0) * (qn - q0) };
        self.info.area = ((p1 - p0) * (q1 - q0) - yard - low) * f as f64 + low * fl as f64;
        self.yard_floor(at(ps, if u { ql } else { q0 }), at(p1, qn), u, turn);
        let g = self.lot.ground;
        let stack = 1.9; // the chimney stands in the yard's inner corner; the walls beside it keep clear of it
        let mut walls: Vec<(V2, V2, usize, usize, bool, f64, f64, u8)> = vec![]; // from, to, floors, on the yard, corner piers, what eaves it has
        const E: u8 = 1; const NO: u8 = 0;
        let c = 0.4;
        if u {
            walls.extend([
                ([p0, q1], [p0, q0], 0, f, false, c, c, E), ([p1, q1], [ps, q1], 0, f, false, c, c, E), ([ps, q1], [p0, q1], 0, f, false, c, c, NO),
                ([p1, qn], [p1, q1], 0, f, false, c, c, NO), ([ps, qn], [p1, qn], 0, f, true, stack, c, E), ([ps, ql], [ps, qn], 0, f, true, c, stack, E),
                ([ps, q0], [ps, ql], fl, f, true, c, c, E), ([p1, ql], [ps, ql], 0, fl, true, c, stack, NO), ([p1, q0], [p1, ql], 0, fl, false, c, c, NO),
                ([p0, q0], [ps, q0], 0, f, false, c, c, NO), ([ps, q0], [p1, q0], 0, fl, false, c, c, NO),
            ].map(|w| w));
        } else {
            walls.extend([
                ([p0, q1], [p0, qn], 0, f, false, c, c, E), ([p1, q1], [p0, q1], 0, f, false, c, c, NO), ([p1, qn], [p1, q1], 0, f, false, c, c, E),
                ([ps, qn], [p1, qn], 0, f, true, c, c, NO), ([p0, qn], [ps, qn], fl, f, true, c, c, NO), ([p0, qn], [p0, q0], 0, fl, false, c, c, NO),
                ([p0, q0], [ps, q0], 0, fl, false, c, c, NO), ([ps, q0], [ps, qn], 0, fl, true, c, c, NO),
            ].map(|w| w));
        }
        // the tall block of a small lot has its ridge along its longer side
        let along_q = u || q1 - qn >= (p1 - p0) * 0.9;
        let mut n_front = 0;
        for (a, b, f0, f1, inner, c0, c1, e) in walls {
            if f0 >= f1 { continue }
            let (a, b) = if turn { (at(b[0], b[1]), at(a[0], a[1])) } else { (a, b) };
            let (c0, c1) = if turn { (c1, c0) } else { (c0, c1) };
            let l = (b[0] - a[0]).hypot(b[1] - a[1]);
            let pl = Pl::wall(a, [(b[0] - a[0]) / l, (b[1] - a[1]) / l]);
            let (south, east) = (pl.z[1] < -0.5, pl.z[0] > 0.5);
            let face = if inner { Face::Yard } else if south || east { Face::Street } else { Face::Back };
            let n = rnd((l - c0 - c1) / self.bay).max(1);
            let bay = (l - c0 - c1) / n as f64;
            let mut load = vec![];
            // loading doors: over the low wing out to its garden, in the yard's end walls where the bridge lands, in a street gable
            if f0 > 0 { load.push(n / 2) }
            if inner && u && f0 == 0 && e == E && (b[0] - a[0]).abs() * if turn { 0.0 } else { 1.0 } + (b[1] - a[1]).abs() * if turn { 1.0 } else { 0.0 } > 0.1 { load.push(if turn { 0 } else { n - 1 }) }
            if inner && u && e == NO { load.push(if turn { n - 1 } else { 0 }) }
            if !inner && face == Face::Street && f1 == f && n >= 2 && f > 1 { load.push(if n > 2 { n / 2 } else if south { 1 } else { 0 }) }
            let mut gs: Vec<G> = (0..n).map(|k| match (g, face) {
                (_, Face::Back) => G::Win,
                (1, Face::Yard) => if (k + n) % 2 == 0 { G::Gate } else { G::Win },
                (1, _) => if south { G::Dock } else if load.contains(&k) { G::Gate } else { G::Win },
                (2, _) => G::Shop(k % 2 == 0),
                (_, Face::Yard) => G::Bistro,
                _ => if south { G::Arcade } else { G::Bistro },
            }).collect();
            if face == Face::Street && f0 == 0 {
                if south && n_front == 0 && g < 3 { let k = if g == 1 { 0 } else { n - 1 }; gs[k] = G::Door; n_front = 1 } else if east && !turn && f1 == f { gs[n - 1] = G::Door }
            }
            let tone = if f1 == fl && fl < f { "WallB" } else { "Wall" };
            let s = Side { pl, l, c0, c1, n, f0, f1, tone, face, load, g: gs, wide: cl(bay * 0.43, 0.85, 1.42), bare: false, tall: false };
            self.side(&s);
            if f0 == 0 && face != Face::Back { let m = if inner { 1.0 } else if south { self.ms } else { self.me }; self.before(&s, m) }
            let eave = f1 == f && if u || along_q { e == E } else { e == NO };
            let part = |u: f64| { let c = pl.p(u, 0.0, -0.3); part(c[0], c[1]) };
            if part(l / 2.0) == 1 { self.cornice(&pl, 0.0, l, zl - 0.02, tone, [part(-0.3) == 0, part(l + 0.3) == 0], false); self.parapet(&pl, l, zl, 0.95, tone) }
            else if eave { self.cornice(&pl, 0.0, l, ze, tone, [false; 2], true) }
        }
        // the roofs
        let dir = |q: V2| -> V3 { let (a, b) = (at(0.0, 0.0), at(q[0], q[1])); [b[0] - a[0], b[1] - a[1], 0.0] };
        let hs = if u { (ps - p0) / 2.0 } else if along_q { (p1 - p0) / 2.0 } else { (q1 - qn) / 2.0 };
        let hh = if u { (q1 - qn) / 2.0 } else { hs };
        let rise = 0.46 * hs.min(hh).max(2.0);
        let chim = at(p1 - 1.1, if along_q { qn + (q1 - qn) * 0.7 } else { qn + (q1 - qn) * 0.25 }); // the small lot's
        let mut roofs: Vec<(V2, V2, f64, f64, bool)> = vec![]; // start of the ridge, its way, half width, length, gable at both ends
        if u {
            roofs.push(([(p0 + ps) / 2.0, q0], [0.0, 1.0], hs, q1 - q0, true));
            roofs.push(([(p0 + ps) / 2.0, (q1 + qn) / 2.0], [1.0, 0.0], hh, p1 - (p0 + ps) / 2.0, false));
        } else if along_q { roofs.push(([(p0 + p1) / 2.0, qn], [0.0, 1.0], hs, q1 - qn, true)) } else { roofs.push(([p0, (qn + q1) / 2.0], [1.0, 0.0], hs, p1 - p0, true)) }
        for (k, (o, way, h, len, both)) in roofs.into_iter().enumerate() {
            let (o, y) = (at(o[0], o[1]), dir(way));
            let x = [y[1], -y[0], 0.0]; // across, so that up is up
            let e = 0.4;
            let pl = Pl::new([o[0] + y[0] * if both { e } else { 0.0 }, o[1] + y[1] * if both { e } else { 0.0 }, 0.0], x, y);
            let len2 = len - if both { 2.0 * e } else { e };
            let r = Roof { pl, u0: -h - EAVE, u1: h + EAVE, um: 0.0, len: len2, ze, z0: ze, zr: ze + rise };
            if both { self.roof(&r, None, None) } else {
                // the wing's roof runs into the back wing's as far as its ridge, there without the eave that would stand out of the gable
                let (k, inn) = (hs, h - 0.4);
                let z = r.zr - inn / (h + EAVE) * rise;
                let mut a = Roof { len: k, ..r };
                if turn { a.u1 = inn; a.ze = z } else { a.u0 = -inn; a.z0 = z }
                self.roof(&a, None, None);
                self.roof(&Roof { pl: pl.to(0.0, k, 0.0), len: len2 - k, ..r }, None, None);
            }
            // gables: at the far end, and at the near one
            let g = Pl::new([o[0] + y[0] * len + x[0] * h, o[1] + y[1] * len + x[1] * h, 0.0], mul(x, -1.0), Z);
            self.gable(&g, 2.0 * h, ze, ze + rise, "Wall", 2, false, 0.8);
            if both { let g = Pl::new([o[0] - x[0] * h, o[1] - x[1] * h, 0.0], x, Z); self.gable(&g, 2.0 * h, ze, ze + rise, "Wall", 2, false, 0.8) }
            if both && len > 5.0 || len > 16.0 { let (a, b) = (len2 * if both { 0.38 } else { 0.55 }, len2 * if both { 0.62 } else { 0.75 }); self.vent(&pl, a, b, r.zr - 0.4, r.zr + 0.5, 0.6) }
            // skylights over the bays
            let mut dice = self.luck(40 + k);
            for right in [true, false] {
                let (sl, l) = r.slope(right);
                let n = rnd(len2 / 2.95).max(1);
                for i in 0..n {
                    let v = len2 * (i as f64 + 0.5) / n as f64;
                    let end = if right { v } else { len2 - v }; // from the start of the ridge
                    if dice.f() < 0.3 || !both && end < hs + 1.2 || k == 0 && u && right != turn && end > qn - q0 - 1.0 { continue }
                    let q = sl.p(v, l * 0.5, 0.0);
                    if !u && (q[0] - chim[0]).hypot(q[1] - chim[1]) < 2.4 { continue }
                    self.skylight(&sl, v, l * 0.36, l * 0.68);
                }
            }
        }
        // the chimney, the galleries, the bridge
        if u {
            let c = at(ps + 0.98, qn - 0.98);
            self.stack_chimney(c[0], c[1], ze + rise + cl(ze * 0.34, 3.6, 7.0));
            if f > 1 { self.galleries(at, turn, ps, p1, ql, qn, fl) }
            self.garden(at(ps, q0), at(p1, ql), zl, 7);
        } else {
            self.chimney(chim[0], chim[1], ze, ze + rise + 1.5, 0.95, 1.4);
            self.garden(at(p0, q0), at(ps, qn), zl, 7);
        }
        let (a, b) = (at(ps, if u { ql } else { q0 }), at(p1, qn));
        self.yard_life([a[0].min(b[0]), a[1].min(b[1])], [a[0].max(b[0]), a[1].max(b[1])], u, turn, if u { stack } else { 0.0 }, f, fl);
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
    /// The works' chimney: eight sides, on a stone foot, with a corbelled head.
    fn stack_chimney(&mut self, x: f64, y: f64, z: f64) {
        let n = 8;
        let g = |r: f64| ngon(x, y, r, n, 0.5);
        let (a, b) = (0.86, 0.60);
        self.m.bx("Trim", x - 0.92, y - 0.92, 0.08, x + 0.92, y + 0.92, 1.0, "b");
        self.m.loft("WallB", &g(a), &g(b), 1.0, z - 0.95);
        for (r0, r1, z0, z1, m) in [(b, 0.78, z - 0.95, z - 0.6, "WallB"), (0.78, 0.78, z - 0.6, z - 0.25, "WallB"), (0.88, 0.88, z - 0.25, z, "Trim")] {
            self.m.loft(m, &g(r0), &g(r1), z0, z1);
            if r0 > 0.8 { let p = g(r0); let q: Vec<V3> = p.iter().rev().map(|c| at(*c, z0)).collect(); self.m.poly(m, &q); let q: Vec<V3> = p.iter().map(|c| at(*c, z1)).collect(); self.m.poly(m, &q) }
        }
        if self.m.mid() { let q: Vec<V3> = g(0.5).iter().map(|c| at(*c, z + 0.01)).collect(); self.m.poly("Shade", &q) }
        let k = 1.0 + (z - 1.95) * 0.78;
        let rz = a + (b - a) * (k - 1.0) / (z - 1.95);
        if self.m.mid() { self.m.loft("Trim", &g(rz + 0.08), &g(rz + 0.06), k, k + 0.35); let q: Vec<V3> = g(rz + 0.06).iter().map(|c| at(*c, k + 0.35)).collect(); self.m.poly("Trim", &q) }
    }
    /// Iron galleries along the back wing at every floor, and a bridge from wing to wing where the yard opens.
    #[allow(clippy::too_many_arguments)]
    fn galleries(&mut self, at: impl Fn(f64, f64) -> V2, turn: bool, ps: f64, p1: f64, ql: f64, qn: f64, fl: usize) {
        let (a, b) = (at(ps, ql), at(ps, (qn - 1.85).min(ql + 14.5))); // (on a long wall only by the stair)
        let (a, b) = if turn { (b, a) } else { (a, b) };
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        let pl = Pl::wall(a, [(b[0] - a[0]) / l, (b[1] - a[1]) / l]);
        let out = 1.25;
        for f in 1..self.f { self.walk(&pl, 0.0, l, zf(f) - 0.02, 0.0, out, true, false) }
        let n = rnd(l / 2.9).max(1);
        let top = zf(self.f - 1);
        for i in 0..=n { let u = (l * i as f64 / n as f64).clamp(0.1, l - 0.1); self.bx(&pl, "Metal", u - 0.07, u + 0.07, 0.1, top, out - 0.14, out, "td") }
        if self.m.l == 2 { for i in 0..=n { let u = (l * i as f64 / n as f64).clamp(0.12, l - 0.12); self.q(&pl, "Metal", u - 0.1, u + 0.1, 0.1, top, out) } }
        // the bridge, in the outermost bay of both wings
        if fl < 2 || qn - ql > 17.0 { return } // (too wide a yard for a bridge)
        let bay = (p1 - ps - 2.3) / rnd((p1 - ps - 2.3) / self.bay).max(1) as f64;
        let p = p1 - 0.4 - bay / 2.0;
        let l = qn - ql;
        let pl = if turn { Pl::wall(at(p, qn), [1.0, 0.0]) } else { Pl::wall(at(p, ql), [0.0, 1.0]) };
        for f in 1..fl.min(if p1 - ps < 7.0 { 2 } else { 3 }) { self.walk(&pl, 0.0, l, zf(f) - 0.02, -0.8, 0.8, true, true) }
        if self.m.near() { for h in [-0.76, 0.76] { let z = GH - 0.14; for (u0, u1) in [(0.0, l * 0.22), (l, l * 0.78)] { self.f4(&pl, "Metal", [u0, z - 1.3, h - 0.04], [u0, z - 1.15, h - 0.04], [u1, z, h - 0.04], [u1, z - 0.15, h - 0.04]); self.f4(&pl, "Metal", [u0, z - 1.15, h + 0.04], [u0, z - 1.3, h + 0.04], [u1, z - 0.15, h + 0.04], [u1, z, h + 0.04]); self.f4(&pl, "Metal", [u0, z - 1.3, h + 0.04], [u0, z - 1.15, h + 0.04], [u1, z, h + 0.04], [u1, z - 0.15, h + 0.04]); self.f4(&pl, "Metal", [u0, z - 1.15, h - 0.04], [u0, z - 1.3, h - 0.04], [u1, z - 0.15, h - 0.04], [u1, z, h - 0.04]) } } }
    }
    /// An iron walk with a railing on its outer side, or on both.
    #[allow(clippy::too_many_arguments)]
    fn walk(&mut self, pl: &Pl, a: f64, b: f64, z: f64, h0: f64, h1: f64, front: bool, both: bool) {
        self.bx(pl, "Metal", a, b, z - 0.16, z, h0, h1, "");
        self.f4(pl, "Wood", [a, z + 0.015, h1 - 0.08], [b, z + 0.015, h1 - 0.08], [b, z + 0.015, h0 + if both { 0.08 } else { 0.0 }], [a, z + 0.015, h0 + if both { 0.08 } else { 0.0 }]);
        for (on, h) in [(front, h1 - 0.06), (both, h0 + 0.02)] {
            if !on { continue }
            let hm = h + 0.04;
            if self.m.near() {
                self.bx(pl, "Metal", a, b, z + 1.0, z + 1.08, h, hm, ""); self.bx(pl, "Metal", a, b, z + 0.12, z + 0.17, h, hm, "");
                let n = rnd((b - a) / if self.lean { 0.5 } else { 0.28 }).max(1);
                for i in 0..=n { let u = (a + (b - a) * i as f64 / n as f64).clamp(a + 0.03, b - 0.03); let w = if i % 5 == 0 { 0.035 } else { 0.016 }; self.bx(pl, "Metal", u - w, u + w, z + if i % 5 == 0 { 0.0 } else { 0.17 }, z + 1.0, h, hm, "td") }
            } else if self.m.mid() { for z0 in [z + 0.95, z + 0.45, z + 0.05] { self.q(pl, "Metal", a, b, z0, z0 + 0.14, h); self.f4(pl, "Metal", [b, z0, h], [a, z0, h], [a, z0 + 0.14, h], [b, z0 + 0.14, h]) } }
        }
    }
    fn yard_floor(&mut self, a: V2, b: V2, u: bool, turn: bool) {
        let (x0, mut y0, mut x1, y1) = (a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1]));
        // out to the lot line on the open side (on both, where the yard is the corner of the lot)
        if !u || !turn { x1 = self.lot.w / 2.0 }
        if !u || turn { y0 = -self.lot.d / 2.0 }
        self.m.bx("Cobble", x0, y0, 0.08, x1, y1, 0.10, "blrfk");
        if self.m.l == 2 { return }
        let k = 0.4;
        if u { let (c, e) = ((x0 + x1) / 2.0, (y0 + y1) / 2.0); if turn { for s in [-0.9, 0.5] { self.m.bx("Pave", c + s, y0, 0.10, c + s + k, y1 - 1.9, 0.115, "b") } } else { for s in [-0.9, 0.5] { self.m.bx("Pave", x0 + 1.9, e + s, 0.10, x1, e + s + k, 0.115, "b") } } }
    }
    /// A tree in a ring of stone, goods or tables, a stair, and piers at the way in.
    #[allow(clippy::too_many_arguments)]
    fn yard_life(&mut self, a: V2, b: V2, u: bool, turn: bool, stack: f64, f: usize, fl: usize) {
        let (w, d) = (b[0] - a[0], b[1] - a[1]);
        let small = w.min(d);
        let (tx, ty) = if u { if turn { (a[0] + w * 0.5, a[1] + d * 0.42) } else { (a[0] + w * 0.56, a[1] + d * 0.5) } } else { (b[0] - w * 0.36, a[1] + d * 0.36) };
        let (mut r, h) = (cl(small * 0.27, 1.0, 2.3), cl(small * 0.95, 4.6, 8.5));
        let (mut tx, mut ty) = (tx, ty);
        if u && f > 1 { // between the stair and the bridge
            let l = if turn { d } else { w };
            let far = l - 1.2 - (l - 2.3) / rnd((l - 2.3) / self.bay).max(1) as f64 / 2.0;
            let near = 2.3_f64.min(l * 0.3);
            r = r.min((far - near) / 2.0 + 0.2).max(0.9);
            if turn { ty = b[1] - (far + near) / 2.0 } else { tx = a[0] + (far + near) / 2.0 }
        }
        let big = u && w > 13.0 && d > 13.0;
        if big { // lawns with trees on both sides of the drive, two deep in a large one
            let (c, e) = ((a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0);
            let (m, back) = (2.4, 3.0);
            let deep = if turn { d } else { w } - m - back;
            let rows = if deep > 17.0 { 2 } else { 1 };
            for side in [-1.0, 1.0] { for k in 0..rows {
                let (t0, t1) = (k as f64 / rows as f64 * deep + if k > 0 { 0.9 } else { 0.0 }, (k + 1) as f64 / rows as f64 * deep - if k + 1 < rows { 0.9 } else { 0.0 });
                let q = if turn { let (p, q) = (c + side * 1.7, c + side * (w / 2.0 - m)); [p.min(q), a[1] + m * 0.7 + t0, p.max(q), a[1] + m * 0.7 + t1] } else { let (p, q) = (e + side * 1.7, e + side * (d / 2.0 - m)); [b[0] - m * 0.7 - t1, p.min(q), b[0] - m * 0.7 - t0, p.max(q)] };
                self.lawn(q, 0.1);
                let n = rnd((q[2] - q[0]).max(q[3] - q[1]) / 7.0).max(1);
                for i in 0..n { let t = (i as f64 + 0.5) / n as f64; let mut z = Dice::at([q[0], q[1], i as f64]); let (x, y) = if q[2] - q[0] > q[3] - q[1] { (q[0] + (q[2] - q[0]) * t, (q[1] + q[3]) / 2.0) } else { ((q[0] + q[2]) / 2.0, q[1] + (q[3] - q[1]) * t) }; self.tree(x, y, 0.4, z.u(5.5, 8.0), z.u(1.6, 2.2)) }
            } }
        } else {
        self.m.prism("Trim", &ngon(tx, ty, cl(r * 0.55, 0.7, 1.1), self.m.pick(10, 8, 6), 0.0), 0.1, 0.5, Some("Leaf"), None);
        self.tree(tx, ty, 0.4, h, r);
        if u && small > 12.0 { let (x, y) = if turn { (tx, ty + d * 0.36) } else { (tx - w * 0.36, ty) }; self.m.prism("Trim", &ngon(x, y, 0.9, self.m.pick(10, 8, 6), 0.0), 0.1, 0.5, Some("Leaf"), None); self.tree(x, y, 0.4, h * 0.85, r * 0.85) }
        }
        // piers with a stone cap where the yard meets the street
        let mut gate = |x: f64, y: f64| { self.m.bx("WallB", x - 0.3, y - 0.3, 0.08, x + 0.3, y + 0.3, 2.1, "bt"); self.m.bx("Trim", x - 0.4, y - 0.4, 2.1, x + 0.4, y + 0.4, 2.35, "b"); if self.m.near() { self.m.bx("Glow", x - 0.14, y - 0.14, 2.35, x + 0.14, y + 0.14, 2.7, "b"); self.m.bx("Metal", x - 0.18, y - 0.18, 2.7, x + 0.18, y + 0.18, 2.78, "b") } };
        if u { if turn { let c = (a[0] + b[0]) / 2.0; let k = (w * 0.3).min(2.6); gate(c - k, a[1] + 0.3); gate(c + k, a[1] + 0.3) } else { let c = (a[1] + b[1]) / 2.0; let k = (d * 0.3).min(2.6); gate(b[0] - 0.3, c - k); gate(b[0] - 0.3, c + k) } }
        else {
            // a low wall along both streets, open where the paths come in
            gate(b[0] - 0.3, a[1] + 0.3);
            let (g0, g1) = (a[0] + 0.05, b[0] - 0.65);
            let k = g1 - g0;
            if k > 3.0 { gate(g0 + k * 0.55 + 0.25, a[1] + 0.3); self.wall_low(g0 + k * 0.55 + 0.5, a[1] + 0.12, g1 + 0.1, a[1] + 0.48) }
            self.wall_low(b[0] - 0.48, a[1] + 0.6, b[0] - 0.12, b[1] - 0.05);
        }
        // the stair to the first gallery or the low roof
        if u && f > 1 && !turn && d - stack > 4.6 {
            let pl = Pl::wall([a[0], a[1] + 0.3], [0.0, 1.0]);
            self.stair(&pl, 0.0, (d - stack - 0.4).min(5.2), 0.1, GH, 1.3, 2.25);
        } else if u && f > 1 && turn && w - stack > 4.6 {
            let l = (w - stack - 0.4).min(5.2);
            let pl = Pl::wall([b[0] - 0.3 - l, b[1]], [1.0, 0.0]);
            self.stair(&pl, l, 0.0, 0.1, GH, 1.3, 2.25);
        } else if !u && fl >= 1 && f > 1 {
            // against the tall block, up to a landing before its first floor
            let l = (w + 0.5).min(4.6);
            if l > 3.0 { let pl = Pl::wall([b[0] - l, b[1]], [1.0, 0.0]); self.stair(&pl, l, 0.0, 0.1, l.min(GH), 0.1, 1.05) }
        }
        let room = |k: f64| w > k && d > k;
        match self.lot.ground {
            1 => if self.m.near() { let (x, y) = (b[0] - 1.0, b[1] - 1.5); for (p, q) in [(0.0, 0.0), (-0.65, 0.1), (-0.3, 0.55)] { self.barrel(x + p, y + q, 0.1) } if room(5.0) { self.cart([tx - 0.2, a[1] + 1.5, 0.0], &Pl { o: [0.0; 3], x: [1.0, 0.0, 0.0], y: Z, z: [0.0, -1.0, 0.0] }) } },
            2 => if room(5.0) && !big { self.bench(tx - 0.9, ty - cl(r * 0.55, 0.7, 1.1) - 0.9) },
            _ => for (x, y) in [(tx, ty - r * 0.5 - 1.7), (tx + 0.3, ty + r * 0.5 + 1.7), (tx + r * 0.5 + 1.9, ty + 0.4)] { if room(5.4) && !big && x > a[0] + 2.4 && x < b[0] + 0.2 && y > a[1] + 1.2 && y < b[1] - 1.6 { self.table(x, y, 0.1, true) } },
        }
        if !u && self.lot.ground == 3 && small > 2.4 { self.table(a[0] + w * 0.36, a[1] + d * 0.7, 0.1, true) }
    }
    fn wall_low(&mut self, x0: f64, y0: f64, x1: f64, y1: f64) {
        if x1 - x0 < 0.2 || y1 - y0 < 0.2 { return }
        self.m.bx("WallB", x0, y0, 0.08, x1, y1, 0.95, if self.m.l == 2 { "b" } else { "bt" }); self.m.bx("Trim", x0 - 0.06, y0 - 0.06, 0.95, x1 + 0.06, y1 + 0.06, 1.1, "b");
    }
    fn bench(&mut self, x: f64, y: f64) { self.m.bx("Wood", x, y - 0.22, 0.48, x + 1.8, y + 0.22, 0.56, ""); for k in [0.15, 1.5] { self.m.bx("Metal", x + k, y - 0.18, 0.08, x + k + 0.12, y + 0.18, 0.48, "bt") } }
    /// An iron stair along a wall, from u0 at z0 up to u1 at z1.
    #[allow(clippy::too_many_arguments)]
    fn stair(&mut self, pl: &Pl, u0: f64, u1: f64, z0: f64, z1: f64, h0: f64, h1: f64) {
        let up = u1 > u0;
        let (a, b) = (u0.min(u1), u0.max(u1));
        let (za, zb) = if up { (z0, z1) } else { (z1, z0) };
        if self.m.l == 2 { self.f4(pl, "Metal", [a, za, h1], [b, zb, h1], [b, zb, h0], [a, za, h0]); return }
        for h in [h0, h1 - 0.06] { // the strings
            let e = [[a, za - 0.1], [b, zb - 0.1], [b, zb + 0.18], [a, za + 0.18]].map(|q: V2| [q[0], q[1].max(0.1)]);
            self.poly(pl, "Metal", &e, h + 0.06); let r: Vec<V2> = e.iter().rev().copied().collect(); self.poly(pl, "Metal", &r, h);
            self.f4(pl, "Metal", [a, za + 0.18, h + 0.06], [b, zb + 0.18, h + 0.06], [b, zb + 0.18, h], [a, za + 0.18, h]);
        }
        if !self.m.near() { self.f4(pl, "Wood", [a, za + 0.05, h1 - 0.06], [b, zb + 0.05, h1 - 0.06], [b, zb + 0.05, h0 + 0.06], [a, za + 0.05, h0 + 0.06]); return }
        let n = rnd((z1 - z0) / 0.2).max(4);
        for i in 0..n {
            let (t, z) = (i as f64 / n as f64, z0 + (z1 - z0) * (i as f64 + 1.0) / n as f64);
            let (p, q) = (u0 + (u1 - u0) * t, u0 + (u1 - u0) * (t + 1.15 / n as f64));
            self.bx(pl, "Wood", p.min(q), p.max(q), z - 0.05, z, h0 + 0.06, h1 - 0.06, "");
        }
        for i in 0..=6 { let t = (i as f64 / 6.0).clamp(0.02, 0.98); let (u, z) = (a + (b - a) * t, za + (zb - za) * t); self.bx(pl, "Metal", u - 0.03, u + 0.03, z, z + 1.05, h1 - 0.05, h1, "td") }
        for (y, t) in [(1.0, 0.07), (0.55, 0.05)] { let e = [[a, za + y], [b, zb + y], [b, zb + y + t], [a, za + y + t]]; self.poly(pl, "Metal", &e, h1); let r: Vec<V2> = e.iter().rev().copied().collect(); self.poly(pl, "Metal", &r, h1 - 0.05) }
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
        for i in 0..n { let t = (i as f64 + 0.5) / n as f64; let mut c = Dice::at([r[0] + t, r[1], z]); let (x, y) = if w >= d { (r[0] + w * t, r[1] + d * c.u(0.3, 0.7)) } else { (r[0] + w * c.u(0.3, 0.7), r[1] + d * t) }; if i % 2 == 0 && w.min(d) > 1.8 { self.tree(x, y, z + 0.3, 2.6, 0.85) } else { self.bush(x, y, z + 0.3, 0.45, 0.7, "Leaf") } }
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
