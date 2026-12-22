//! OCEAN LINER: a white ship moored at the street corner, after the Aquatic Park Bathhouse (San Francisco, 1939) and the
//! streamlined hotels of Miami Beach. Ribbon windows wrap round corners under thin eyebrow ledges, the decks step back
//! like a superstructure, a finned stair tower with portholes and a banded funnel make the skyline.
//! SHAPE 1 liner, 2 corner tower, 3 two funnels. GROUND 1 hotel, 2 shops, 3 terrace cafe.
//! Paint: White = ledges, rims, rails, window frames (warm white in every finish); Wall = the wall bands; Strip = the
//! recessed wall between the windows; Accent = fins, stripes, piers.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Board, Info, Lot};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// window depth, eyebrow ledge, the deeper ledge at a deck edge
const REC: f64 = 0.22;
const EY: f64 = 0.2;
const EYD: f64 = 0.46;
/// of the window ribbon, above the floor line
const SILL: f64 = 0.44;
const HEAD: f64 = 2.98;
/// "another volume swallows it for good"
const INF: i64 = 999;
/// height of the far level's strip that stands for the piers and bars of a ribbon
const RIB: f64 = 0.2;
const PIER: f64 = 0.33;
type M4 = &'static str;

fn cnt(x: f64) -> i64 { round_even(x) as i64 }
fn hyp(a: V2, b: V2) -> f64 { (b[0] - a[0]).hypot(b[1] - a[1]) }
fn n2(x: f64, y: f64) -> V2 { let l = x.hypot(y); if l == 0.0 { [x, y] } else { [x / l, y / l] } }
fn up3(o: V2) -> V3 { [o[0], o[1], 0.0] }
const UP: V3 = [0.0, 0.0, 1.0];
fn sorted(a: f64, b: f64) -> (f64, f64) { if a <= b { (a, b) } else { (b, a) } }

/// an ellipse of n points, turned by `rot`
fn ell(x: f64, y: f64, rx: f64, ry: f64, n: usize, rot: f64) -> Vec<V2> {
    let (c, s) = (rot.cos(), rot.sin());
    (0..n).map(|i| { let t = 2.0 * PI * (i as f64 + 0.5) / n as f64; let (a, b) = (rx * t.cos(), ry * t.sin()); [x + a * c - b * s, y + a * s + b * c] }).collect()
}
/// how much wider a ring of few corners must be to cover what the circle covers
fn full(n: usize) -> f64 { let t = 2.0 * PI / n as f64; (t / t.sin()).sqrt() }
fn round(x: f64, y: f64, r: f64, n: usize) -> Vec<V2> { ngon(x, y, r, n, 0.5) }
fn area(p: &[V2]) -> f64 { (0..p.len()).map(|i| { let q = p[(i + 1) % p.len()]; p[i][0] * q[1] - q[0] * p[i][1] }).sum::<f64>() * 0.5 }
fn inside(p: &[V2], x: f64, y: f64) -> bool {
    let mut c = false;
    let mut a = p[p.len() - 1];
    for &b in p { if (a[1] > y) != (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0] { c = !c } a = b }
    c
}
fn bbox(p: &[V2]) -> [f64; 4] {
    p.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |b, q| [b[0].min(q[0]), b[1].min(q[1]), b[2].max(q[0]), b[3].max(q[1])])
}
/// the smallest ring round some points
fn hull(p: &[V2]) -> Vec<V2> {
    let r = |v: f64| (v * 1e4).round() / 1e4;
    let mut p: Vec<V2> = p.iter().map(|q| [r(q[0]), r(q[1])]).collect();
    p.sort_by(|a, b| a.partial_cmp(b).unwrap());
    p.dedup();
    let half = |p: &[V2]| {
        let mut o: Vec<V2> = vec![];
        for &q in p {
            while o.len() > 1 { let (a, b) = (o[o.len() - 2], o[o.len() - 1]); if (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) <= 1e-6 { o.pop(); } else { break } }
            o.push(q);
        }
        o.pop();
        o
    };
    let mut a = half(&p);
    p.reverse();
    a.extend(half(&p));
    a
}
fn normal(p: &[V3]) -> V3 { let mut s = [0.0; 3]; for i in 1..p.len() - 1 { s = add(s, cross(sub(p[i], p[0]), sub(p[i + 1], p[0]))) } s }
/// a ring grown by s with true corners
fn grow(p: &[V2], s: f64) -> Vec<V2> {
    let n = p.len();
    (0..n).map(|i| {
        let (z, a, b) = (p[(i + n - 1) % n], p[i], p[(i + 1) % n]);
        let (e, f) = (n2(a[1] - z[1], z[0] - a[0]), n2(b[1] - a[1], a[0] - b[0]));
        let k = 1.0 + e[0] * f[0] + e[1] * f[1];
        [a[0] + (e[0] + f[0]) / k * s, a[1] + (e[1] + f[1]) / k * s]
    }).collect()
}
/// the part of a ring with lo <= coordinate `ax` <= hi
fn clip(p: &[V2], ax: usize, lo: f64, hi: f64) -> Vec<V2> {
    let mut p = p.to_vec();
    for (s, c) in [(1.0, lo), (-1.0, -hi)] {
        let mut o = vec![];
        for i in 0..p.len() {
            let (a, b) = (p[(i + p.len() - 1) % p.len()], p[i]);
            let (da, db) = (s * a[ax] - c, s * b[ax] - c);
            if (da < 0.0) != (db < 0.0) { o.push(lerp2(a, b, da / (da - db))) }
            if db >= 0.0 { o.push(b) }
        }
        p = o;
        if p.len() < 3 { return vec![] }
    }
    p
}

/// A straight frame on a wall: u along, w outward, z up; its length, its bays and their width.
#[derive(Clone, Copy, Debug)]
struct Wall { a: V2, d: V2, o: V2, l: f64, n: i64, b: f64, tight: bool }
impl Wall {
    fn new(a: V2, d: V2, o: V2, l: f64) -> Wall { Wall { a, d, o, l, n: 1, b: l, tight: false } }
    fn p(&self, u: f64, w: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * w, self.a[1] + self.d[1] * u + self.o[1] * w, z] }
    fn q(&self, u: f64, w: f64) -> V2 { let p = self.p(u, w, 0.0); [p[0], p[1]] }
}
/// a piece of a ring: its corner number i, or the wall after corner i
#[derive(Clone, Copy, PartialEq, Debug)]
enum Part { A(usize), W(usize) }
use Part::{A, W};
type P4 = [f64; 4];
type Seg = (P4, P4, f64);
struct Arc { i0: usize, k: usize, r: f64, big: bool }
/// A polygon with rounded corners; every point knows its outward normal.
struct Ring {
    v: Vec<P4>, arcs: Vec<Arc>, walls: Vec<Option<Wall>>, els: Vec<(Part, Vec<Seg>)>, seg: Vec<Seg>, len: f64,
    /// first floor on which a part can be seen (INF: never)
    lo: Vec<(Part, i64)>,
    /// at the middle and far levels: the ring as the near level has it, so that the furniture stands in the same places
    near: Option<Box<Ring>>,
}
#[derive(Clone)]
struct RingOpt<'a> { pitch: &'a [f64], odd: bool, big: &'a [usize], lo: Vec<(Part, i64)> }
impl Default for RingOpt<'_> { fn default() -> Self { RingOpt { pitch: &[3.8], odd: false, big: &[], lo: vec![] } } }
/// paint that is shaded round (mats: the same colour as the plain one)
fn soft(m: M4) -> M4 { match m { "Wall" => "WallR", "Accent" => "AccentR", "White" => "WhiteR", m => m } }
fn seg(p: P4, q: P4) -> Seg { (p, q, (q[0] - p[0]).hypot(q[1] - p[1])) }
impl Ring {
    fn new(level: u8, fine: f64, pts: &[V2], rad: &[f64], o: RingOpt) -> Ring {
        let n = pts.len();
        let mut s = Ring { v: vec![], arcs: vec![], walls: vec![], els: vec![], seg: vec![], len: 0.0, lo: vec![], near: None };
        if level > 0 { s.near = Some(Box::new(Ring::new(0, fine, pts, rad, o.clone()))) }
        s.lo = o.lo;
        for i in 0..n {
            let (v, r, a, b) = (pts[i], rad[i], pts[(i + n - 1) % n], pts[(i + 1) % n]);
            let (di, d) = (n2(v[0] - a[0], v[1] - a[1]), n2(b[0] - v[0], b[1] - v[1]));
            let left = di[0] * d[1] - di[1] * d[0] > 0.0;
            let c = [v[0] - di[0] * r + d[0] * r, v[1] - di[1] * r + d[1] * r];
            let mut k = cnt((4.0 + r * 1.25) * fine).max(4) as usize;
            k += k % 2;
            if level == 1 { k = (k * 3 / 10 * 2).max(4) } else if level == 2 { k = if r > 3.0 { 4 } else if r > 1.5 { 3 } else { 2 } }
            if r < 0.1 { k = 2 }
            let sg = if left { 1.0 } else { -1.0 };
            let (t0, i0) = ((-di[0]).atan2(di[1]), s.v.len());
            for q in 0..=k { let t = t0 + sg * PI / 2.0 * q as f64 / k as f64; let (nx, ny) = (t.cos(), t.sin()); s.v.push([c[0] + sg * nx * r, c[1] + sg * ny * r, nx, ny]) }
            s.arcs.push(Arc { i0, k, r, big: o.big.contains(&i) || !left });
        }
        for i in 0..n {
            let a = &s.arcs[i];
            s.els.push((A(i), (a.i0..a.i0 + a.k).map(|j| seg(s.v[j], s.v[j + 1])).collect()));
            let e = seg(s.v[a.i0 + a.k], s.v[s.arcs[(i + 1) % n].i0]);
            let (p, q, l) = e;
            if l > 1e-3 { s.els.push((W(i), vec![e])) }
            if l < 0.6 { s.walls.push(None); continue }
            let d = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
            let mut w = Wall::new([p[0], p[1]], d, [d[1], -d[0]], l);
            w.n = cnt(l / o.pitch[i.min(o.pitch.len() - 1)]).max(1);
            if o.odd && i == 0 && w.n % 2 == 0 { w.n += if l / (w.n + 1) as f64 > 1.95 { 1 } else { -1 } }
            w.b = l / w.n as f64;
            w.tight = w.b < 1.7;
            s.walls.push(Some(w));
        }
        s.seg = s.segs(0, |l| l < INF);
        s.len = s.seg.iter().map(|g| g.2).sum();
        s
    }
    fn f(&self) -> &Ring { self.near.as_deref().unwrap_or(self) }
    fn low(&self, k: Part, f0: i64) -> i64 { self.lo.iter().find(|q| q.0 == k).map_or(f0, |q| q.1) }
    fn segs(&self, f0: i64, ok: impl Fn(i64) -> bool) -> Vec<Seg> { self.els.iter().filter(|e| ok(self.low(e.0, f0))).flat_map(|e| e.1.iter().copied()).collect() }
    /// the ring `d` inside its walls, with plain corners
    fn inner(&self, d: f64) -> Vec<V2> {
        let mut o = vec![];
        for (t, s) in &self.els {
            let (a, b) = (s[0].0, s[s.len() - 1].1);
            match t {
                A(i) if self.arcs[*i].r < d + 0.1 && a[2] * b[3] - a[3] * b[2] > 0.0 => o.push([a[0] - (a[2] + b[2]) * d, a[1] - (a[3] + b[3]) * d]),
                A(_) => o.extend([[a[0] - a[2] * d, a[1] - a[3] * d], [b[0] - b[2] * d, b[1] - b[3] * d]]),
                W(_) => {}
            }
        }
        o
    }
    fn poly(&self, off: f64) -> Vec<V2> {
        let mut o: Vec<V2> = vec![];
        for v in &self.v { let q = [v[0] + v[2] * off, v[1] + v[3] * off]; if o.last().is_none_or(|p| hyp(*p, q) > 1e-3) { o.push(q) } }
        if hyp(o[0], o[o.len() - 1]) < 1e-3 { o.pop(); }
        o
    }
    /// a flat frame standing on corner i, at t (0 to 1) round the turn
    fn arcwall(&self, i: usize, t: f64) -> Wall {
        let a = &self.arcs[i];
        let q = a.i0 as f64 + t * a.k as f64;
        let j = (q as usize).min(a.i0 + a.k - 1);
        let (f, p, b) = (q - j as f64, self.v[j], self.v[j + 1]);
        let g = |k: usize| p[k] + (b[k] - p[k]) * f;
        let n = n2(g(2), g(3));
        Wall::new([g(0), g(1)], [-n[1], n[0]], n, 0.0)
    }
    fn arcsegs(&self, i: usize, a: f64, b: f64) -> Vec<Seg> {
        let c = &self.arcs[i];
        let (k0, k1) = (cnt(a * c.k as f64) as usize, cnt(b * c.k as f64) as usize);
        (c.i0 + k0..c.i0 + k1).map(|j| seg(self.v[j], self.v[j + 1])).collect()
    }
    fn wseg(&self, i: usize) -> Option<Seg> { self.els.iter().find(|e| e.0 == W(i)).map(|e| e.1[0]) }
    fn min_r(&self) -> f64 { self.arcs.iter().map(|a| a.r).fold(f64::MAX, f64::min) }
}

/// Keeps furniture inside the rail, off the next tier and off each other.
struct Deck { p: Vec<V2>, z: f64, u: Vec<Vec<V2>>, t: Vec<[f64; 3]> }
impl Deck {
    fn new(r: &Ring, z: f64, u: Vec<Vec<V2>>) -> Deck { Deck { p: r.f().poly(-0.45), z, u, t: vec![] } }
    fn ok(&self, x: f64, y: f64, m: f64) -> bool {
        if self.t.iter().any(|t| hyp([x, y], [t[0], t[1]]) <= m + t[2] - 0.02) { return false }
        (0..8).all(|t| { let a = t as f64 * PI / 4.0; let (px, py) = (x + m * a.cos(), y + m * a.sin()); inside(&self.p, px, py) && !self.u.iter().any(|u| inside(u, px, py)) })
    }
    fn put(&mut self, x: f64, y: f64, m: f64) -> bool { if self.ok(x, y, m) { self.t.push([x, y, m]); true } else { false } }
}

struct G<'a> {
    m: &'a mut Mesh, r: Rand, w: f64, d: f64, h: f64, vol: f64, ground: u8,
    /// head of the ground floor: a little lower where a deck lies straight on top of it
    gh: f64,
    /// metres between glazing bars: very big buildings are drawn with fewer
    mul: f64,
    /// segments of a round corner
    fine: f64,
    /// a very big building: thinner planting, flat glazing bars, fewer posts
    big: bool,
    /// it has its pool
    wet: bool,
    /// floor area so far; solid volumes, for dropping what nobody can see
    keep: f64, hide: Vec<(Vec<V2>, f64, f64)>,
    info: Info,
    /// awnings of the far level: wall, from, to, height, depth, cloth
    cloth: Vec<(Wall, f64, f64, f64, f64, M4)>,
    /// coarser levels and slim houses: plain solids inside the walls, so that no small opening looks through the house
    core: Vec<(Vec<V2>, f64, f64)>,
}
const BOARD: [M4; 5] = ["Accent", "Fabric", "White", "Accent", "Strip"];

impl G<'_> {
    fn ring(&self, pts: &[V2], rad: &[f64], o: RingOpt) -> Ring { Ring::new(self.m.l, self.fine, pts, rad, o) }
    // ------------------------------------------------ flat pieces on a wall
    fn face(&mut self, w: &Wall, m: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        self.m.quad_uv(m, w.p(u0, o, z0), w.p(u1, o, z0), w.p(u1, o, z1), w.p(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [0.0; 2])
    }
    fn glass(&mut self, w: &Wall, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        self.m.quad_uv("Glass", w.p(u0, o, z0), w.p(u1, o, z0), w.p(u1, o, z1), w.p(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [w.l.max(u1 - u0), self.h])
    }
    /// a box on a wall; `f`: which faces besides the front: t top, e ends, u underside, b back
    #[allow(clippy::too_many_arguments)]
    fn slab(&mut self, w: &Wall, m: &str, u0: f64, u1: f64, w0: f64, w1: f64, z0: f64, z1: f64, f: &str) {
        let far = self.m.l > 0; // seen from above and from afar: no underside, no back, nothing thin
        if far { let mut q = [u1 - u0, w1 - w0, z1 - z0]; q.sort_by(|a, b| a.partial_cmp(b).unwrap()); if q[1] < THIN[self.m.l as usize] { return } }
        self.face(w, m, u0, u1, w1, z0, z1);
        let p = |u, o, z| w.p(u, o, z);
        if f.contains('t') { self.m.quad(m, p(u0, w1, z1), p(u1, w1, z1), p(u1, w0, z1), p(u0, w0, z1)) }
        if f.contains('e') { self.m.quad(m, p(u1, w1, z0), p(u1, w0, z0), p(u1, w0, z1), p(u1, w1, z1)); self.m.quad(m, p(u0, w0, z0), p(u0, w1, z0), p(u0, w1, z1), p(u0, w0, z1)) }
        if f.contains('u') && !far { self.m.quad(m, p(u0, w0, z0), p(u1, w0, z0), p(u1, w1, z0), p(u0, w1, z0)) }
        if f.contains('b') && (!far || (u1 - u0 > 1.2 && z1 - z0 > 1.5)) { self.m.quad(m, p(u1, w0, z0), p(u0, w0, z0), p(u0, w0, z1), p(u1, w0, z1)) }
    }
    /// sweep a profile [(out, z)] round a ring. Going up = a wall, going out = a soffit, coming back in = a top.
    fn belt(&mut self, s: &[Seg], mats: &[M4], prof: &[V2]) {
        let mut u = 0.0;
        for (p, q, l) in s {
            for i in 0..prof.len() - 1 {
                let (a, b) = (prof[i], prof[i + 1]);
                let f = |v: &P4, e: V2| [v[0] + v[2] * e[0], v[1] + v[3] * e[0], e[1]];
                let mut m = mats[i.min(mats.len() - 1)];
                if m != "White" && (p[2] - q[2]).abs() + (p[3] - q[3]).abs() > 1e-6 && a[0] == b[0] { m = soft(m) } // an upright band on a round corner is shaded round
                self.m.quad_uv(m, f(p, a), f(q, a), f(q, b), f(p, b), [[u, a[1]], [u + l, a[1]], [u + l, b[1]], [u, b[1]]], [0.0; 2]);
            }
            u += l;
        }
    }
    /// the same for glass: from (off, z0) to (off1, z1)
    #[allow(clippy::too_many_arguments)]
    fn gbelt(&mut self, s: &[Seg], len: f64, off: f64, z0: f64, off1: f64, z1: f64) {
        let mut u = 0.0;
        for (p, q, l) in s {
            let f = |v: &P4, o: f64, z: f64| [v[0] + v[2] * o, v[1] + v[3] * o, z];
            self.m.quad_uv("Glass", f(p, off, z0), f(q, off, z0), f(q, off1, z1), f(p, off1, z1), [[u, z0], [u + l, z0], [u + l, z1], [u, z1]], [len, self.h]);
            u += l;
        }
    }
    // ------------------------------------------------ small pieces
    #[allow(clippy::too_many_arguments)]
    fn lathe(&mut self, mats: &[M4], x: f64, y: f64, z: f64, prof: &[V2], n: usize, cap: bool) {
        let r = prof.iter().map(|p| p[0]).fold(0.0, f64::max);
        if r < self.m.pick(0.0, 0.2, 0.75) { return }
        let n = self.m.pick(n, if n > 18 { 16 } else { (n * 2 / 3).max(5) }, if n > 18 { 8 } else { 5 });
        let g = if self.m.l == 2 { full(n) } else { 1.0 };
        for i in 0..prof.len() - 1 {
            let (a, b, m) = (prof[i], prof[i + 1], mats[i.min(mats.len() - 1)]);
            let m = if n > 7 && (a[0] - b[0]).abs() < 0.03 && (b[1] - a[1]).abs() > 0.1 { soft(m) } else { m };
            self.m.loft(m, &round(x, y, a[0] * g, n), &round(x, y, b[0] * g, n), z + a[1], z + b[1])
        }
        if cap { let e = prof[prof.len() - 1]; let p = round(x, y, e[0] * g, n); self.flat(mats[mats.len() - 1], &p, z + e[1]) }
    }
    fn flat(&mut self, m: &str, p: &[V2], z: f64) { let p: Vec<V3> = p.iter().map(|q| at(*q, z)).collect(); self.m.poly(m, &p) }
    fn down(&mut self, m: &str, p: &[V2], z: f64) { let p: Vec<V3> = p.iter().rev().map(|q| at(*q, z)).collect(); self.m.poly(m, &p) }
    fn disc(&mut self, m: &str, x: f64, y: f64, z: f64, r: f64, n: usize) { self.flat(m, &round(x, y, r, n), z) }
    /// a flat polygon given a thickness e (a vector); faces come out the right way round by themselves
    fn plate(&mut self, m: &str, p: &[V3], e: V3, edge: &str) {
        let mut s = [0.0; 3];
        for i in 1..p.len() - 1 { s = add(s, cross(sub(p[i], p[0]), sub(p[i + 1], p[0]))) }
        let mut p = p.to_vec();
        if dot(s, e) < 0.0 { p.reverse() }
        let q: Vec<V3> = p.iter().map(|a| add(*a, e)).collect();
        self.m.poly(m, &q);
        let r: Vec<V3> = p.iter().rev().copied().collect();
        self.m.poly(m, &r);
        for i in 0..p.len() { let j = (i + 1) % p.len(); self.m.quad(edge, p[i], p[j], q[j], q[i]) }
    }
    fn porthole(&mut self, w: &Wall, u: f64, z: f64, r: f64, rim: &str, o: f64) {
        let n = self.m.pick(if z < 6.0 { 16 } else { 12 }, 8, 6);
        let p = |k: f64, e: f64| -> Vec<V3> { (0..n).map(|i| { let t = 2.0 * PI * (i as f64 + 0.5) / n as f64; w.p(u + k * t.cos(), o + e, z + k * t.sin()) }).collect() };
        let g = |s: &mut Self, p: &[V3]| { let uv: Vec<V2> = p.iter().map(|q| [q[0], q[2]]).collect(); s.m.poly_uv("Glass", p, &uv, [0.0; 2]) };
        if self.m.l > 0 { let e = if self.m.l == 1 { 0.1 } else { 0.02 }; self.m.poly(rim, &p(r + 0.15, e)); g(self, &p(r, e + 0.03)); return }
        let r4 = [p(r + 0.17, -0.14), p(r + 0.13, 0.13), p(r, 0.13), p(r, 0.03)];
        for k in 0..3 { for i in 0..n { let j = (i + 1) % n; self.m.quad(rim, r4[k][i], r4[k][j], r4[k + 1][j], r4[k + 1][i]) } }
        g(self, &r4[3])
    }
    /// a thin sheet seen from both sides
    fn both(&mut self, m: &str, p: &[V3], gap: f64) {
        let n = norm(cross(sub(p[2], p[0]), sub(p[3], p[1])));
        self.m.poly(m, p);
        let r: Vec<V3> = p.iter().rev().map(|q| sub(*q, mul(n, gap))).collect();
        self.m.poly(m, &r);
    }
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64) {
        let j = self.r.uniform(0.88, 1.12);
        if self.m.l == 2 { let r = r * 0.9; let p = |e: f64| rect(x - e * r, y - e * r, x + e * r, y + e * r); self.m.loft("Leaf", &p(0.95), &p(0.6), z - 0.2, z + h * 0.9); self.flat("Leaf", &p(0.6), z + h * 0.9); return }
        if self.m.l > 0 { self.lathe(&["Leaf"], x, y, z, &[[r * 0.8, 0.0], [r * j, h * 0.5], [r * 0.4, h]], 6, true); return }
        self.lathe(&["Leaf"], x, y, z, &[[r * 0.75, 0.0], [r * j, h * 0.45], [r * 0.45, h]], if self.big { 6 } else { 7 }, true)
    }
    fn pot(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64) { self.lathe(&["Trim"], x, y, z, &[[r * 0.78, 0.0], [r, h * 0.85], [r, h]], 10, true) }
    fn palm(&mut self, x: f64, y: f64, z: f64, h: f64, k: f64) {
        self.pot(x, y, z, 0.62 * k, 0.6);
        let a = self.r.random() * 6.0;
        let lean = [a.cos() * 0.35, a.sin() * 0.35];
        let t = [[x, y, z + 0.55], [x + lean[0] * 0.4, y + lean[1] * 0.4, z + h * 0.55], [x + lean[0], y + lean[1], z + h]];
        if self.m.l == 2 { let p = round(x + lean[0], y + lean[1], 1.35 * k, 5); for i in 0..5 { self.m.poly("Leaf", &[at(p[i], z + h - 0.4 * k), at(p[(i + 1) % 5], z + h - 0.4 * k), [x + lean[0], y + lean[1], z + h + 0.2]]) } return }
        let sect: Vec<V2> = (0..5).map(|i| { let t = 2.0 * PI * i as f64 / 5.0; [0.13 * t.cos(), 0.13 * t.sin()] }).collect();
        if self.m.near() { self.m.sweep("Deck", &t, &sect, &[[1.0, 0.0, 0.0]; 3], false, Some(&[1.2, 0.9, 0.7])) }
        let [x, y, z] = t[2];
        let nf = if self.big { 8 } else { 9 };
        for i in 0..nf {
            let t = a + 2.0 * PI * i as f64 / nf as f64;
            let (l, up, c, s) = ((1.75 + 0.35 * (i % 2) as f64) * k, if i % 2 == 1 { 0.55 } else { 0.25 }, t.cos(), t.sin());
            if self.m.l == 1 { // one bent leaf
                let e = |r: f64, w: f64, zz: f64| [[x + c * r - s * w, y + s * r + c * w, zz], [x + c * r + s * w, y + s * r - c * w, zz]];
                let (a, b, d) = (e(0.1, 0.12 * k, z), e(l * 0.45, 0.32 * k, z + up * k * 0.9 - 0.2), e(l, 0.1 * k, z + up * 0.3 - 1.1 * k));
                self.m.quad("Leaf", a[1], b[1], b[0], a[0]);
                self.m.quad("Leaf", b[1], d[1], d[0], b[0]);
                continue
            }
            let mut pr: Option<[V3; 3]> = None;
            let big = self.big;
            for q in (0..4).filter(|q| !(big && *q == 2)) {
                let f = q as f64 / 3.0;
                let (r, zz, w) = (l * f, z + up * (PI * f * 0.9).sin() * k - 1.15 * f * f * k, [0.12, 0.34, 0.27, 0.03][q] * k);
                let ring = [[x + c * r - s * w, y + s * r + c * w, zz - 0.1], [x + c * r, y + s * r, zz + 0.05], [x + c * r + s * w, y + s * r - c * w, zz - 0.1]];
                if let Some(p) = pr { for g in 0..2 { let q = [p[g + 1], ring[g + 1], ring[g], p[g]]; if z < 9.0 { self.both("Leaf", &q, 0.05) } else { self.m.poly("Leaf", &q) } } }
                pr = Some(ring);
            }
        }
    }
    /// sun lounger, its head towards direction t
    fn lounger(&mut self, x: f64, y: f64, z: f64, t: f64) {
        let (c, s) = (t.cos(), t.sin());
        let (ax, ay) = ([s, -c, 0.0], [c, s, 0.0]);
        let o = |a: f64, h: f64| [x + c * a, y + s * a, z + h];
        if self.m.l > 0 { // the cloth alone
            let e = |a: f64, h: f64| [add(o(a, h), mul(ax, -0.31)), add(o(a, h), mul(ax, 0.31))];
            let (p, q, r) = (e(-0.9, 0.39), e(0.4, 0.41), e(1.0, if self.m.l == 1 { 0.9 } else { 0.45 }));
            if self.m.l == 1 { self.m.quad("Fabric", p[0], p[1], q[1], q[0]); self.m.quad("Fabric", q[0], q[1], r[1], r[0]) } else { self.m.quad("Fabric", p[0], p[1], r[1], r[0]) }
            return
        }
        self.m.obox("White", o(-0.25, 0.2), ax, ay, UP, 0.68, 1.35, 0.1, "b");
        self.m.obox("Fabric", o(-0.25, 0.3), ax, ay, UP, 0.6, 1.3, 0.09, "b");
        let e = mul(ax, 0.62);
        let p = [o(0.42, 0.3), o(1.0, 0.78), o(1.0, 0.9), o(0.36, 0.4)].map(|p| sub(p, mul(e, 0.5)));
        self.plate("Fabric", &p, e, "Fabric");
        if self.vol > 26000.0 { self.m.obox("White", o(-0.2, 0.0), ax, ay, UP, 0.5, 1.0, 0.2, "bt") } else { for a in [-0.8, 0.35] { self.m.obox("White", o(a, 0.0), ax, ay, UP, 0.6, 0.07, 0.2, "bt") } }
    }
    fn parasol(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64, a: &str) {
        let n = 8;
        let near = self.m.near();
        self.lathe(&["White"], x, y, z, &[[0.3, 0.0], [0.3, 0.1], [0.05, 0.14], [0.045, h]], 5, false);
        let p = round(x, y, r, n);
        for i in 0..n {
            let (p, q, m) = (p[i], p[(i + 1) % n], if i % 2 == 1 { a } else { "White" });
            self.m.poly(m, &[at(p, z + h - if near { 0.35 } else { 0.45 }), at(q, z + h - if near { 0.35 } else { 0.45 }), [x, y, z + h + 0.2]]);
            if !near { continue }
            self.m.poly(m, &[at(q, z + h - 0.36), at(p, z + h - 0.36), [x, y, z + h + 0.17]]);
            self.m.quad(m, at(p, z + h - 0.55), at(q, z + h - 0.55), at(q, z + h - 0.35), at(p, z + h - 0.35));
        }
    }
    fn table(&mut self, x: f64, y: f64, z: f64, chairs: usize, t: f64) {
        if self.m.l == 2 { self.disc("White", x, y, z + 0.6, 0.6, 5) }
        if self.m.l == 1 { // the seats alone
            for i in 0..chairs { let a = t + 2.0 * PI * i as f64 / chairs as f64; let (c, s) = (a.cos(), a.sin()); let p = |r: f64, q: f64, h: f64| [x + c * r - s * q, y + s * r + c * q, z + h]; self.m.quad("Accent", p(1.0, -0.23, 0.66), p(1.0, 0.23, 0.66), p(0.52, 0.23, 0.46), p(0.52, -0.23, 0.46)) }
        }
        if self.m.l > 0 { return } // always under a parasol
        self.lathe(&["White"], x, y, z, &[[0.26, 0.0], [0.05, 0.06], [0.05, 0.7]], 5, false);
        self.lathe(&["White"], x, y, z + 0.7, &[[0.42, 0.0], [0.42, 0.06]], 8, true);
        for i in 0..chairs {
            let a = t + 2.0 * PI * i as f64 / chairs as f64;
            let (c, s) = (a.cos(), a.sin());
            let (o, ax, ay) = ([x + c * 0.78, y + s * 0.78, z], [-s, c, 0.0], [-c, -s, 0.0]);
            if self.big { self.m.obox("Accent", o, ax, ay, UP, 0.44, 0.44, 0.48, "b") } else {
                self.m.obox("White", o, ax, ay, UP, 0.3, 0.3, 0.4, "bt");
                self.m.obox("Accent", add(o, [0.0, 0.0, 0.4]), ax, ay, UP, 0.44, 0.44, 0.08, "b");
            }
            self.m.obox("Accent", [x + c * 0.99, y + s * 0.99, z + 0.48], ax, ay, UP, 0.44, 0.06, 0.4, "b");
        }
    }
    /// ship's ventilator, its mouth towards t
    fn cowl(&mut self, x: f64, y: f64, z: f64, t: f64, k: f64) {
        if self.m.l == 2 { let p = |e: f64| rect(x - e * k, y - e * k, x + e * k, y + e * k); self.m.loft("White", &p(0.26), &p(0.36), z, z + 2.2 * k); self.flat("White", &p(0.36), z + 2.2 * k); return }
        self.lathe(&["White"], x, y, z, &[[0.46 * k, 0.0], [0.46 * k, 0.14], [0.3 * k, 0.16]], 8, false);
        let (c, s) = (t.cos(), t.sin());
        let p = [[x, y, z], [x, y, z + 1.15 * k], [x + c * 0.1 * k, y + s * 0.1 * k, z + 1.55 * k], [x + c * 0.42 * k, y + s * 0.42 * k, z + 1.78 * k], [x + c * 0.66 * k, y + s * 0.66 * k, z + 1.8 * k]];
        let sn = self.m.pick(10, 6, 6);
        let sect: Vec<V2> = (0..sn).map(|i| { let t = 2.0 * PI * i as f64 / sn as f64; [t.cos(), t.sin()] }).collect();
        self.m.sweep("White", &p, &sect, &[[-c, -s, 0.0], [-c, -s, 0.0], [-c * 0.7, -s * 0.7, 0.7], [-c * 0.2, -s * 0.2, 1.0], UP], false, Some(&[0.3 * k, 0.3 * k, 0.36 * k, 0.45 * k, 0.5 * k]));
        let e = p[4];
        let mouth = |e_: f64, o: f64| -> Vec<V3> { sect.iter().map(|v| { let (a, b) = (e_ * k * v[0], e_ * k * v[1]); [e[0] + c * o - s * a, e[1] + s * o + c * a, e[2] + b] }).collect() };
        self.m.poly("White", &mouth(0.5, 0.0));
        self.m.poly("FunD", &mouth(0.4, 0.02));
    }
    /// raked oval funnel on a low louvred house: this is where the lift gear and fans are. t = which way is aft
    fn funnel(&mut self, x: f64, y: f64, z: f64, t: f64, k: f64) {
        let (c, s) = (t.cos(), t.sin());
        let g = if self.m.l == 2 { full(8) } else { 1.0 };
        let (n, a, b, h) = (self.m.pick(32, 16, 8), 2.35 * k * g, 1.55 * k * g, 5.4 * k);
        let hn = self.m.pick(24, 12, 8);
        let e = |f: f64, g: f64| ell(x + c * f * h * 0.16, y + s * f * h * 0.16, a * g * (1.0 - 0.05 * f), b * g * (1.0 - 0.05 * f), n, t);
        let q = |e: f64| ell(x + c * 0.3, y + s * 0.3, a * 1.45 + e, b * 1.5 + e, hn, t);
        let (b0, b2) = (q(0.0), q(0.08));
        self.m.loft("WallR", &b0, &b0, z, z + 1.15 * k);
        self.flat(if self.m.l == 2 { "White" } else { "Trim" }, &b0, z + 1.15 * k);
        if self.m.mid() { self.m.loft("White", &b2, &b2, z + 0.95 * k, z + 1.15 * k + 0.04); self.m.loft("White", &b2, &q(-0.12), z + 1.15 * k + 0.04, z + 1.15 * k + 0.04) }
        if self.m.near() { for i in 0..2 { let zz = z + (0.25 + 0.32 * i as f64) * k; self.m.loft("Metal", &b2, &b2, zz, zz + 0.16 * k); self.m.loft("Metal", &b2, &b0, zz + 0.16 * k, zz + 0.16 * k) } }
        if self.m.l == 1 { self.m.loft("Metal", &b2, &b2, z + 0.25 * k, z + 0.73 * k) }
        let z = z + 1.15 * k;
        let l: &[(f64, M4)] = if self.m.mid() { &[(0.0, "Fun"), (0.50, "FunW"), (0.60, "Fun"), (0.67, "FunW"), (0.77, "Fun"), (0.89, "FunD"), (1.0, "")] } else { &[(0.0, "Fun"), (0.52, "FunW"), (0.72, "Fun"), (0.89, "FunD"), (1.0, "")] };
        for i in 0..l.len() - 1 { self.m.loft(l[i].1, &e(l[i].0, 1.0), &e(l[i + 1].0, 1.0), z + h * l[i].0, z + h * l[i + 1].0) }
        let q = 1.0 - 1.0 / h;
        self.m.loft("White", &e(1.0, 1.0), &e(1.0, 0.88), z + h, z + h);
        self.m.loft("Trim", &e(1.0, 0.88), &e(q, 0.86), z + h, z + h - 1.0);
        self.flat("Smoke", &e(q, 0.86), z + h - 1.0);
        if !self.m.near() { return }
        let o = [x + c * q * h * 0.16, y + s * q * h * 0.16];
        for i in [-1.0, 0.0, 1.0] {
            let p = [o[0] + c * i * a * 0.5, o[1] + s * i * a * 0.5];
            self.lathe(&["Metal"], p[0], p[1], z + h - 1.02, &[[0.36 * k, 0.0], [0.36 * k, 0.8], [0.27 * k, 0.8], [0.27 * k, 0.62]], 10, false);
            self.disc("Dark", p[0], p[1], z + h - 0.4, 0.28 * k, 10);
        }
        for i in [-0.75f64, -0.25, 0.25, 0.75] {
            let l = 2.0 * b * 0.86 * (1.0 - i * i).sqrt() * 0.94;
            self.m.obox("Metal", [o[0] + c * i * a * 0.86, o[1] + s * i * a * 0.86, z + h - 0.3], [-s, c, 0.0], [-c, -s, 0.0], UP, l, 0.07, 0.07, "");
        }
        self.lathe(&["Metal"], x - c * (a + 0.22), y - s * (a + 0.22), z - 0.05, &[[0.11, 0.0], [0.11, h * 0.8]], 6, true);
    }
    fn flagmast(&mut self, x: f64, y: f64, z: f64, h: f64) {
        self.lathe(&["White"], x, y, z, &[[0.17, 0.0], [0.13, h * 0.5], [0.06, h]], 6, true);
        self.lathe(&["Metal"], x, y, z + h, &[[0.12, 0.0], [0.14, 0.12], [0.03, 0.24]], 6, true);
        let (c, s) = (0.35f64.cos(), 0.35f64.sin());
        self.m.obox("White", [x, y, z + h * 0.55], [c, s, 0.0], [-s, c, 0.0], UP, 2.2, 0.09, 0.09, "");
        if self.m.l > 0 { let p = |i: usize, r: f64| { let t = 2.0 * PI * i as f64 / 3.0; [x + r * t.cos(), y + r * t.sin()] }; for i in 0..3 { self.m.quad("White", at(p(i, 0.17), z), at(p(i + 1, 0.17), z), at(p(i + 1, 0.09), z + h), at(p(i, 0.09), z + h)) } }
        if self.m.l == 1 { self.m.obox("Fabric", [x + 0.92 * c, y + 0.92 * s, z + h - 1.38], [c, s, 0.0], [-s, c, 0.0], UP, 1.65, 0.08, 1.18, "b"); return }
        if self.m.l == 2 { self.m.obox("Fabric", [x + 0.7 * c, y + 0.7 * s, z + h - 1.6], [c, s, 0.0], [-s, c, 0.0], UP, 1.2, 0.08, 1.45, "b"); return }
        let p = |i: usize| { let f = 0.1 + 0.55 * i as f64; let g = 0.14 * (i as f64 * 1.5).sin(); [x + c * f - s * g, y + s * f + c * g] };
        for i in 0..3 { let (a, b) = (p(i), p(i + 1)); self.both("Fabric", &[at(a, z + h - 1.35), at(b, z + h - 1.4), at(b, z + h - 0.25), at(a, z + h - 0.15)], 0.03) }
    }
    fn post(&mut self, w: &Wall, u: f64, off: f64, z0: f64, z1: f64) {
        let mut p = [w.q(u - 0.05, off - 0.03), w.q(u, off + 0.055), w.q(u + 0.05, off - 0.03)];
        if area(&p) <= 0.0 { p.reverse() }
        self.m.prism("White", &p, z0, z1 - 0.04, None, None)
    }
    /// white pipe rail round a deck
    fn rail(&mut self, rg: &Ring, off: f64, z0: f64, z1: f64, ok: &dyn Fn(Part) -> bool) {
        if self.m.l == 2 { return }
        let (k, bars) = (0.045, if self.vol > 26000.0 { 1 } else { 2 });
        let s: Vec<Seg> = rg.els.iter().filter(|e| ok(e.0)).flat_map(|e| e.1.iter().copied()).collect();
        for q in 0..if self.m.l == 1 { 1 } else { bars } { let z = z1 - q as f64 * (z1 - z0) / bars as f64; self.belt(&s, &["White"], &[[off + k, z - 0.08], [off, z], [off - k, z - 0.08]]) }
        if self.m.l > 0 { return }
        for (i, w) in rg.walls.iter().enumerate() {
            let Some(w) = w else { continue };
            if !ok(W(i)) { continue }
            let m = cnt(w.l / if self.big { 3.2 } else { 2.5 }).max(1);
            for j in 0..=m { self.post(w, w.l * j as f64 / m as f64, off, z0, z1) }
        }
        for (i, a) in rg.arcs.iter().enumerate() {
            if !ok(A(i)) { continue }
            let m = cnt(a.r * PI / 2.0 / 2.5).max(1);
            for j in 1..m { let v = rg.arcwall(i, j as f64 / m as f64); self.post(&v, 0.0, off, z0, z1) }
        }
    }
    fn roundrail(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64) {
        if self.m.l == 2 { return }
        let n = 28;
        let t = [[r - 0.04, h - 0.07], [r + 0.045, h - 0.07], [r, h], [r - 0.04, h - 0.07]];
        self.lathe(&["White"], x, y, z, &t, n, false);
        if self.m.near() { for i in 0..n / 2 { let t = 2.0 * PI * (2.0 * i as f64 + 0.5) / n as f64; self.m.prism("White", &round(x + r * t.cos(), y + r * t.sin(), 0.05, 3), z, z + h - 0.05, None, None) } }
    }
    /// timber deck in two tones, the boards running along the ship
    fn planks(&mut self, p: &[V2], z: f64, ax: usize, w: f64) {
        if p.len() < 3 { return }
        if self.m.l == 2 { self.flat("DeckF", p, z); return }
        let b = bbox(p);
        let (lo, hi) = (b[ax], b[ax + 2]);
        let n = cnt((hi - lo) / w).max(3);
        let w = (hi - lo) / n as f64;
        for i in 0..n { let q = clip(p, ax, lo + i as f64 * w, lo + (i + 1) as f64 * w); if q.len() > 2 { self.flat(if i % 3 == 1 { "Deck2" } else { "Deck" }, &q, z) } }
    }
    // ------------------------------------------------ the wall: one storey of ribbon window, one narrow band with its eyebrow
    /// a flat glazing bar; on slim houses, where it stands out against the sky past a round corner, with a back
    fn gbar(&mut self, w: &Wall, u: f64, h: f64, o: f64, a: f64, b: f64) {
        self.face(w, "White", u - h, u + h, o, a, b);
        if self.vol < 2000.0 { self.m.quad("White", w.p(u + h, o, a), w.p(u - h, o, a), w.p(u - h, o, b), w.p(u + h, o, b)) }
    }
    fn mull(&mut self, w: &Wall, u: f64, a: f64, b: f64) {
        if self.m.l > 0 || self.big || a > 5.5 { let h = if self.m.near() { 0.055 } else { 0.045 }; self.gbar(w, u, h, -REC + 0.06, a, b); return }
        self.m.quad("White", w.p(u - 0.055, -REC, a), w.p(u, -REC + 0.13, a), w.p(u, -REC + 0.13, b), w.p(u - 0.055, -REC, b));
        self.m.quad("White", w.p(u, -REC + 0.13, a), w.p(u + 0.055, -REC, a), w.p(u + 0.055, -REC, b), w.p(u, -REC + 0.13, b));
    }
    /// a ribbon: dark glass and coloured piers, both set back behind the wall band
    fn windows(&mut self, rg: &Ring, z: f64, solid: &[(usize, i64)], ok: &dyn Fn(Part) -> bool) {
        let (a, b) = (z + SILL, z + HEAD);
        let m = a + 1.62;
        let bars = !self.big && (self.m.near() || self.vol < 3000.0);
        if self.m.l == 2 { // only the sill: glass and piers stand behind it from top to bottom
            for (t, s) in rg.els.iter().filter(|e| ok(e.0)) { self.belt(s, &[if matches!(t, A(_)) { "Rib" } else { "Strip" }], &[[0.02, a], [-0.2, a + RIB]]) }
            return
        }
        let o = if self.m.near() { -0.1 } else { -REC }; // a blind corner; flush with the glass where the piers have no sides
        for (t, s) in &rg.els {
            if !ok(*t) { continue }
            match *t {
                A(i) => {
                    let c = &rg.arcs[i];
                    if c.r < 1.0 { self.belt(s, &["Strip"], &[[o, a], [o, b]]); continue }
                    self.gbelt(s, rg.len, -REC, a, -REC, b);
                    if bars { self.belt(s, &["White"], &[[-REC + 0.06, m], [-REC + 0.06, m + 0.08]]) }
                    let k = rg.f().arcs[i].k;
                    let st = if c.r * PI / 2.0 / (k as f64) < 1.0 || self.vol > 20000.0 { 2 } else { 1 };
                    for q in (st..k).step_by(st) { let w = rg.arcwall(i, q as f64 / k as f64); self.mull(&w, 0.0, a, b) }
                }
                W(i) => {
                    let Some(w) = rg.walls[i].filter(|w| !w.tight) else { self.belt(s, &["Strip"], &[[o, a], [o, b]]); continue };
                    self.gbelt(s, rg.len, -REC, a, -REC, b);
                    if bars { self.belt(s, &["White"], &[[-REC + 0.06, m], [-REC + 0.06, m + 0.08]]) }
                    let h = 0.34;
                    for j in 0..=w.n {
                        let u = j as f64 * w.b;
                        let shut = solid.contains(&(i, j));
                        if j < w.n && shut { self.face(&w, "Strip", u + h, u + w.b - h, -0.103, a, b); self.porthole(&w, u + w.b / 2.0, (a + b) / 2.0, 0.62, "White", -0.1) }
                        self.slab(&w, "Strip", (u - h).max(0.0), (u + h).min(w.l), -REC, -0.1, a, b, if self.m.near() { "e" } else { "" });
                        if j < w.n && !shut {
                            let k = cnt((w.b - 0.68) / self.mul).max(2);
                            for q in 1..k { self.mull(&w, u + 0.34 + (w.b - 0.68) * q as f64 / k as f64, a, b) }
                        }
                    }
                }
            }
        }
    }
    /// Far level: the windows of all floors f0 to f1 behind the wall bands, each part in one piece from top to bottom:
    /// glass, the coloured piers and blind bays, and one white strip a bay for its glazing bars.
    fn shaft(&mut self, rg: &Ring, f0: i64, f1: i64, solid: &[(usize, i64)]) {
        if self.m.l < 2 { return }
        for (t, s) in &rg.els {
            let f = rg.low(*t, f0).max(f0).max(1);
            if f >= f1 { continue }
            let (a, b) = (f as f64 * FL + SILL, (f1 - 1) as f64 * FL + HEAD);
            let blind = match *t { A(i) => rg.arcs[i].r < 1.0, W(i) => rg.walls[i].is_none_or(|w| w.tight) };
            if blind { self.belt(s, &["Strip"], &[[-0.2, a], [-0.2, b]]); continue }
            self.gbelt(s, rg.len, -0.2, a, -0.2, b);
            match *t {
                W(i) => if let Some(w) = rg.walls[i] {
                    for (_, j) in solid.iter().filter(|q| q.0 == i && q.1 < w.n) { for g in f..f1 { let (u, z) = ((*j as f64 + 0.5) * w.b, g as f64 * FL + (SILL + HEAD) / 2.0); self.face(&w, "White", u - 0.42, u + 0.42, 0.0, z - 0.42, z + 0.42) } } // portholes
                    let mut u = 0.0;
                    for j in 0..=w.n { // from pier to pier; blind bays join them
                        if j < w.n && solid.contains(&(i, j)) { continue }
                        let c = j as f64 * w.b;
                        self.face(&w, "Strip", u, (c + PIER).min(w.l), -0.08, a, b);
                        u = (c + w.b - PIER).max(0.0);
                        if j < w.n { // its glazing bars, never more than two
                            let k = cnt((w.b - 0.68) / self.mul).max(2);
                            let (m, h) = ((k - 1).min(2), if k == 2 { 0.075 } else { 0.024 * (k - 1) as f64 + 0.012 });
                            for q in 1..=m { let c = c + 0.34 + (w.b - 0.68) * q as f64 / (m + 1) as f64; self.face(&w, "White", c - h, c + h, -0.17, a, b) }
                        }
                    }
                },
                A(i) => if self.vol < 3000.0 { // on small houses the round corners are half the wall: their bars too
                    let k = rg.f().arcs[i].k;
                    let st = if rg.arcs[i].r * PI / 2.0 / (k as f64) < 0.8 { 2 } else { 1 };
                    for q in (st..k).step_by(st) { let w = rg.arcwall(i, q as f64 / k as f64); self.gbar(&w, 0.0, 0.045, -0.15, a, b) }
                }
            }
        }
    }
    /// foot of a tier that rises from a deck
    fn plinth(&mut self, s: &[Seg], z: f64, t: f64, back: f64) {
        if self.m.l == 2 { self.belt(s, &["Rib"], &[[0.04, z - 0.02], [0.02, t]]); let _ = back; return }
        self.belt(s, &["Accent", "Accent", "Wall", "White", "White", "Strip"], &[[0.05, z - 0.02], [0.05, z + 0.26], [0.0, z + 0.26], [0.0, t - 0.13], [0.08, t - 0.09], [0.08, t], [-back, t + 0.02]])
    }
    /// From the window head at z0 to the next sill at z1: eyebrow, wall, and a coloured sill, so that from above glass,
    /// piers and sill read as one dark ribbon between white bands.
    fn band(&mut self, s: &[Seg], z0: f64, z1: f64, back: f64) {
        let e = EY;
        match self.m.l { // the lip under the sill is only seen from the pavement
            0 if z0 > 9.0 && self.vol > 26000.0 => self.belt(s, &["White", "White", "Wall", "Strip"], &[[-back, z0], [e, z0 + 0.06], [0.0, z0 + 0.24], [0.02, z1], [-back.min(REC), z1 + 0.02]]),
            0 if z0 > 9.0 => self.belt(s, &["White", "White", "White", "Wall", "Strip"], &[[-back, z0], [e, z0], [e + 0.02, z0 + 0.15], [0.0, z0 + 0.24], [0.02, z1], [-back.min(REC), z1 + 0.02]]),
            0 => self.belt(s, &["White", "White", "White", "Wall", "White", "Strip"], &[[-back, z0], [e, z0], [e + 0.02, z0 + 0.15], [0.0, z0 + 0.24], [0.0, z1 - 0.1], [0.05, z1], [-back.min(REC), z1 + 0.02]]),
            1 => self.belt(s, &["White", "White", "Wall", "Strip"], &[[e, z0], [e + 0.02, z0 + 0.15], [0.0, z0 + 0.24], [0.02, z1], [-REC, z1 + 0.02]]),
            _ => self.belt(s, &["White", if self.vol < 400.0 { "White" } else { "WhiteF" }], &[[0.2, z0], [0.02, z0 + 0.28], [0.02, z1]]),
        }
    }
    /// window head at z0, deck at zd, a solid bulwark with a coloured line and a rounded coping
    fn parapet(&mut self, rg: &Ring, z0: f64, zd: f64, ok: &dyn Fn(Part) -> bool) {
        let (e, h) = (EYD, 0.62);
        let s: Vec<Seg> = rg.els.iter().filter(|e| ok(e.0)).flat_map(|e| e.1.iter().copied()).collect();
        if self.m.l == 1 { self.belt(&s, &["White", "White", "Wall", "Accent", "White"], &[[e, z0], [e + 0.03, z0 + 0.18], [0.0, z0 + 0.3], [0.02, zd - 0.14], [0.02, zd + 0.3], [0.05, zd + h + 0.05], [-0.27, zd + h + 0.05], [-0.27, zd - 0.02]]) }
        if self.m.l == 2 { self.belt(&s, &["White", if self.vol < 400.0 { "White" } else { "WhiteF" }, "Accent", "White"], &[[e * 0.85, z0], [0.02, z0 + 0.35], [0.02, zd - 0.14], [0.02, zd + 0.3], [0.05, zd + h + 0.15], [-0.3, zd + h + 0.15], [-0.3, zd - 0.02]]) }
        let pr = [[-REC, z0], [e, z0], [e + 0.03, z0 + 0.18], [0.0, z0 + 0.3], [0.0, zd + h - 0.1], [0.08, zd + h + 0.05], [-0.27, zd + h + 0.05], [-0.27, zd - 0.02]];
        if self.m.l == 2 { return }
        if self.m.near() { self.belt(&s, &["White", "White", "White", "Wall", "White"], &pr); self.belt(&s, &["Accent"], &[[0.035, zd - 0.14], [0.035, zd + 0.3]]) }
        // where it runs into a taller part it gets a proper end
        let n = rg.els.len();
        for q in 0..n {
            let (k, s) = &rg.els[q];
            if !ok(*k) { continue }
            for (v, nb) in [(s[0].0, (q + n - 1) % n), (s[s.len() - 1].1, (q + 1) % n)] {
                if !ok(rg.els[nb].0) { let p: Vec<V3> = pr.iter().map(|o| [v[0] + v[2] * o[0], v[1] + v[3] * o[0], o[1]]).collect(); self.both("White", &p, 0.03) }
            }
        }
    }
    /// ordinary floors f0 to f1 of one ring, finished with a railed deck. f0 = 0 leaves the ground floor to somebody else.
    #[allow(clippy::too_many_arguments)]
    fn tier(&mut self, rg: &Ring, f0: i64, f1: i64, deck: bool, ax: usize, solid: &[(usize, i64)], keep: Option<f64>, deckp: Option<Vec<V2>>) {
        self.keep += keep.unwrap_or_else(|| area(&rg.f().poly(0.0)) * (f1 - f0) as f64);
        let (zt, gh) = (f1 as f64 * FL, self.gh);
        self.hide.push((rg.poly(-0.6), (f0 as f64 * FL).max(gh + 0.06) - 0.03, zt - 0.03));
        if f0 == 0 && rg.min_r() > 1.0 { self.hide.push((grow(&rg.poly(0.0), -1.85), 0.0, zt - 0.03)) }
        if f0 == 0 && rg.min_r() > 1.0 { self.solid(rg, 2.0, 0.0, gh.min(zt - 0.1)) }
        self.solid(rg, 0.5, if f0 == 0 { gh + 0.05 } else { f0 as f64 * FL }, zt - 0.1);
        for f in f0.max(1)..f1 {
            let z = f as f64 * FL;
            let (new, on) = (rg.segs(f0, |l| l == f), rg.segs(f0, |l| l < f));
            self.plinth(&new, z, z + SILL, REC);
            self.band(&on, if f == 1 { gh } else { z - FL + HEAD }, z + SILL, if f == 1 { 1.75 } else { REC });
            self.windows(rg, z, solid, &|k| rg.low(k, f0) <= f);
        }
        self.shaft(rg, f0, f1, solid);
        let vis = |k: Part| rg.low(k, f0) <= f1;
        self.parapet(rg, if f1 > 1 { zt - FL + HEAD } else { gh }, zt, &vis);
        if f1 == 1 && f0 == 0 && self.m.near() { self.belt(&rg.segs(0, |l| l <= 0), &["White"], &[[-1.75, gh], [-REC, gh]]) }
        if deck { self.planks(&deckp.unwrap_or_else(|| rg.poly(-0.26)), zt, ax, 1.05); self.rail(rg, -0.09, zt + 0.67, zt + 1.22, &vis) }
    }
    fn solid(&mut self, rg: &Ring, d: f64, a: f64, b: f64) {
        let c = bbox(&rg.poly(0.0));
        let least = (c[2] - c[0]).min(c[3] - c[1]);
        if (self.m.near() && least > 9.0) || b - a < 0.5 || least < 2.0 * d + 1.0 { return } // near: only the slimmest, where the stair cuts into a round corner
        self.core.push((rg.inner(d), a, b));
    }
    /// the wheelhouse: glass leaning out under a thin round roof
    fn bridge(&mut self, rg: &Ring, f0: i64, f1: i64, ax: usize, big: bool) -> f64 {
        self.keep += area(&rg.f().poly(0.0)) * (f1 - f0) as f64;
        self.hide.push((rg.poly(-0.3), f0 as f64 * FL - 0.03, f1 as f64 * FL - 0.02));
        self.solid(rg, 0.5, f0 as f64 * FL, f1 as f64 * FL - 0.7);
        for f in f0..f1 - 1 {
            let z = f as f64 * FL;
            if f == f0 { self.plinth(&rg.seg, z, z + SILL, REC) } else { self.band(&rg.seg, z - FL + HEAD, z + SILL, REC) }
            self.windows(rg, z, &[], &|_| true);
        }
        self.shaft(rg, f0, f1 - 1, &[]);
        let z = (f1 - 1) as f64 * FL;
        let (s, t, l) = (z + 0.85, z + 2.95, 0.42);
        if f1 - f0 > 1 { self.band(&rg.seg, z - FL + HEAD, s, REC) } else { self.plinth(&rg.seg, z, s, 0.1) }
        self.gbelt(&rg.seg, rg.len, if self.m.l == 2 { 0.02 } else { -0.12 }, s, l, t);
        let mut mx: Vec<Wall> = vec![];
        for w in rg.walls.iter().flatten() { let k = cnt(w.l / 1.25).max(2); mx.extend((0..=k).map(|q| Wall::new(w.q(w.l * q as f64 / k as f64, 0.0), w.d, w.o, 0.0))) }
        for (i, c) in rg.arcs.iter().enumerate() { let k = cnt(c.r * PI / 2.0 / 1.1).max(2); mx.extend((1..k).map(|q| rg.arcwall(i, q as f64 / k as f64))) }
        if self.m.l == 1 { for w in &mx { let p = |u: f64, o: f64, z: f64| w.p(u, o, z); self.m.quad("White", p(-0.06, -0.04, s), p(0.06, -0.04, s), p(0.06, l + 0.08, t), p(-0.06, l + 0.08, t)) } }
        if self.m.near() { for w in &mx {
            let p = |u: f64, g: f64| (w.p(u, -0.12 + g, s), w.p(u, l + g, t));
            let ((a0, a1), (b0, b1), (c0, c1), (d0, d1)) = (p(-0.06, 0.1), p(0.06, 0.1), p(-0.06, -0.02), p(0.06, -0.02));
            self.m.quad("White", a0, b0, b1, a1);
            self.m.quad("White", c0, a0, a1, c1);
            self.m.quad("White", b0, d0, d1, b1);
        } }
        if self.m.l == 2 { self.belt(&rg.seg, &["Accent", "White"], &[[0.96, t], [1.0, t + 0.42], [0.25, t + 0.72], [0.1, t + 0.6]]) }
        else { self.belt(&rg.seg, &["White", "White", "Accent", "White"], &[[l - 0.1, t], [0.92, t], [1.0, t + 0.12], [1.0, t + 0.42], [0.92, t + 0.52], [0.25, t + 0.72], [0.25, t + 0.6]]) }
        if big { self.belt(&rg.seg, &["Trim"], &[[0.26, t + 0.62], [-0.65, t + 0.62]]) } else { self.flat("Trim", &rg.poly(0.26), t + 0.62) }
        if big { self.planks(&rg.poly(-0.55), t + 0.66, ax, 1.05); self.rail(rg, -0.2, t + 0.64, t + 1.6, &|_| true); return t + 0.67 }
        t + 0.62
    }
    /// glazed doors out to a deck, in a proud frame as high as the window ribbon
    fn deckdoor(&mut self, w: &Wall, u: f64, z: f64, wd: f64) {
        if self.m.l == 2 { self.glass(w, u - wd / 2.0, u + wd / 2.0, 0.1, z + 0.12, z + HEAD - 0.2); self.face(w, "White", u - 0.13, u + 0.13, 0.14, z, z + HEAD - 0.1); return }
        let h = HEAD - 0.13;
        self.slab(w, "White", u - wd / 2.0 - 0.16, u + wd / 2.0 + 0.16, -0.2, 0.16, z, z + h + 0.1, "te");
        self.glass(w, u - wd / 2.0, u + wd / 2.0, 0.18, z + 0.12, z + h - 0.08);
        if self.m.l == 1 { self.face(w, "White", u - 0.06, u + 0.06, 0.2, z + 0.1, z + h - 0.06); for q in [1.0, 2.35] { self.face(w, "White", u - wd / 2.0, u + wd / 2.0, 0.2, z + q - 0.01, z + q + 0.1) } return }
        self.slab(w, "White", u - 0.05, u + 0.05, 0.16, 0.24, z + 0.1, z + h - 0.06, "te");
        for q in [1.0, 2.35] { self.slab(w, "White", u - wd / 2.0, u + wd / 2.0, 0.16, 0.22, z + q, z + q + 0.08, "teu") }
    }
    /// half round balcony: a solid round front with the ship's coloured line, a pipe rail, a glazed door
    fn balcony(&mut self, w: &Wall, u: f64, z: f64) {
        let (n, rx, ry) = (self.m.pick(if self.vol > 26000.0 { 6 } else { 8 }, 6, 4), 1.35, 1.05);
        let p = |e: f64, zz: f64| -> Vec<V3> { (0..=n).map(|i| { let t = PI * i as f64 / n as f64; w.p(u + (rx + e) * t.cos(), 0.02 + (ry + e) * t.sin(), zz) }).collect() };
        let skirt = |g: &mut Self, m: &str, a: Vec<V3>, b: Vec<V3>| for i in 0..n { g.m.quad(m, a[i + 1], a[i], b[i], b[i + 1]) };
        skirt(self, "WhiteR", p(0.0, z - 0.12), p(0.0, z + 0.72));
        skirt(self, "White", p(0.0, z + 0.72), p(-0.12, z + 0.72));
        skirt(self, "White", p(-0.12, z + 0.72), p(-0.12, z + 0.08));
        self.m.poly("Trim", &{ let mut q = p(-0.12, z + 0.08); q.reverse(); if normal(&q)[2] < 0.0 { q.reverse() } q });
        if self.m.l == 2 { return }
        skirt(self, "AccentR", p(0.03, z + 0.2), p(0.03, z + 0.46));
        if self.m.near() {
            self.m.poly("White", &{ let mut q = p(0.0, z - 0.12); if normal(&q)[2] > 0.0 { q.reverse() } q });
            let zz = z + 1.02;
            let t = [p(-0.1, zz - 0.07), p(-0.01, zz - 0.07), p(-0.06, zz)];
            for (a, b) in [(0, 1), (1, 2), (2, 0)] { for i in 0..n { self.m.quad("White", t[a][i + 1], t[a][i], t[b][i], t[b][i + 1]) } }
            let q = p(-0.06, z);
            for i in (1..n).step_by(2) { self.m.prism("White", &round(q[i][0], q[i][1], 0.04, 3), z + 0.7, z + 0.98, None, None) }
        }
        self.deckdoor(w, u, z + 0.08, 1.5);
    }
    // ------------------------------------------------ ground floors
    /// glass block wall that follows the ring
    fn block(&mut self, s: &[Seg], off: f64, z0: f64, z1: f64) {
        if self.m.l > 0 { self.belt(s, &["BlockF"], &[[off + 0.02, z0], [off + 0.02, z1]]); return }
        self.belt(s, &["Block"], &[[off, z0], [off, z1]]);
        let n = cnt((z1 - z0) / 0.42).max(2);
        for q in 0..=n { let z = z0 + (z1 - z0) * q as f64 / n as f64; self.belt(s, &["White"], &[[off + 0.03, z - 0.025], [off + 0.03, z + 0.025]]) }
        for (p, q, l) in s {
            let m = cnt(l / 0.45).max(1);
            let w = Wall::new([p[0], p[1]], [(q[0] - p[0]) / l, (q[1] - p[1]) / l], n2(p[2] + q[2], p[3] + q[3]), *l);
            for j in 0..m { let u = l * j as f64 / m as f64; self.face(&w, "White", u - 0.025, u + 0.025, off + 0.035, z0, z1) }
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn blockflat(&mut self, w: &Wall, u0: f64, u1: f64, off: f64, z0: f64, z1: f64, g: f64) {
        if self.m.l > 0 { self.face(w, "BlockF", u0, u1, off + 0.02, z0, z1); return }
        self.face(w, "Block", u0, u1, off, z0, z1);
        let (n, m) = (cnt((z1 - z0) / g).max(2), cnt((u1 - u0) / g).max(2));
        for q in 0..=n { let z = z0 + (z1 - z0) * q as f64 / n as f64; self.face(w, "White", u0, u1, off + 0.02, z - 0.025, z + 0.025) }
        for q in 0..=m { let u = u0 + (u1 - u0) * q as f64 / m as f64; self.face(w, "White", u - 0.025, u + 0.025, off + 0.025, z0, z1) }
    }
    /// a flat ring (or a disc, r0 = 0) on a wall, from angle a0 to a1
    #[allow(clippy::too_many_arguments)]
    fn ringface(&mut self, m: &str, w: &Wall, u: f64, z: f64, off: f64, r0: f64, r1: f64, n: usize, a0: f64, a1: f64) {
        let p = |r: f64, i: usize| { let t = a0 + (a1 - a0) * i as f64 / n as f64; w.p(u + r * t.cos(), off, z + r * t.sin()) };
        for i in 0..n { if r0 > 0.0 { self.m.quad(m, p(r1, i), p(r1, i + 1), p(r0, i + 1), p(r0, i)) } else { self.m.poly(m, &[p(r1, i), p(r1, i + 1), w.p(u, off, z)]) } }
    }
    /// glazed leaves in a thin metal frame, each with a round porthole handle, a transom light above
    #[allow(clippy::too_many_arguments)]
    fn door(&mut self, w: &Wall, u: f64, off: f64, wd: f64, h: f64, top: f64, lv: usize) {
        let (a, b, m) = (u - wd / 2.0, u + wd / 2.0, "Metal");
        if self.m.l == 2 { return }
        if self.m.l == 1 { self.glass(w, a, b, off + 0.04, 0.05, top); return }
        for (x0, x1) in [(a - 0.09, a), (b, b + 0.09)] { self.slab(w, m, x0, x1, off - 0.12, off + 0.12, 0.05, top, "e") }
        self.slab(w, m, a - 0.09, b + 0.09, off - 0.12, off + 0.14, h, h + 0.1, "teu");
        self.glass(w, a, b, off, 0.05, h);
        if top > h + 0.2 { self.glass(w, a, b, off, h + 0.1, top) }
        self.slab(w, m, a, b, off, off + 0.06, 0.05, 0.28, "t");
        if lv == 1 { self.slab(w, "White", a + 0.07, b - 0.07, off, off + 0.05, 0.28, 0.95, "t") } // small doors have a painted lower panel
        for q in 0..lv {
            let (x0, x1) = (a + wd * q as f64 / lv as f64, a + wd * (q + 1) as f64 / lv as f64);
            for x in [x0 + 0.035, x1 - 0.035] { self.slab(w, m, x - 0.035, x + 0.035, off, off + 0.06, 0.28, h, "e") }
            let c = (x0 + x1) / 2.0 + if lv == 1 { 0.0 } else if q % 2 == 0 { 0.1 } else { -0.1 };
            self.ringface(m, w, c, 1.4, off + 0.07, 0.2, 0.29, if self.big { 10 } else { 16 }, 0.0, 2.0 * PI);
            self.ringface("Block", w, c, 1.4, off + 0.05, 0.0, 0.21, if self.big { 8 } else { 12 }, 0.0, 2.0 * PI);
        }
    }
    /// rounded canvas awning in broad stripes, or plain with a white hem
    #[allow(clippy::too_many_arguments)]
    fn awning(&mut self, w: &Wall, u0: f64, u1: f64, z: f64, out: f64, m: &str, plain: bool) {
        if self.m.l == 2 { self.cloth.push((*w, u0, u1, z, out, if plain { "White" } else if m == "Accent" { "ClothA" } else { "ClothF" })); return }
        let pr = [[-0.02, z], [out * 0.45, z - 0.05], [out * 0.8, z - 0.18], [out, z - 0.38], [out, z - 0.56]];
        let mut k = cnt((u1 - u0) / if self.vol < 20000.0 { 0.55 } else { 0.9 }).max(3);
        k += (k % 2 == 0) as i64;
        if plain { k = 1 }
        for i in 0..k {
            let (a, b) = (u0 + (u1 - u0) * i as f64 / k as f64, u0 + (u1 - u0) * (i + 1) as f64 / k as f64);
            let c = if i % 2 == 1 { "White" } else { m };
            if self.m.l > 0 { // slope and front
                self.m.quad(c, w.p(a, out, z - 0.36), w.p(b, out, z - 0.36), w.p(b, 0.0, z), w.p(a, 0.0, z));
                self.m.quad(if plain { "White" } else { c }, w.p(a, out, z - 0.56), w.p(b, out, z - 0.56), w.p(b, out, z - 0.36), w.p(a, out, z - 0.36));
                continue
            }
            for q in 0..4 {
                let ([o0, z0], [o1, z1]) = (pr[q], pr[q + 1]);
                self.m.quad(if plain && q == 3 { "White" } else { c }, w.p(a, o1, z1), w.p(b, o1, z1), w.p(b, o0, z0), w.p(a, o0, z0));
                self.m.quad(c, w.p(a, o0, z0 - 0.03), w.p(b, o0, z0 - 0.03), w.p(b, o1 - 0.02, z1 - 0.03), w.p(a, o1 - 0.02, z1 - 0.03));
            }
        }
        if self.m.l > 0 { return }
        for (u, s) in [(u0, -1.0), (u1, 1.0)] {
            let mut p: Vec<V3> = pr.iter().map(|q| w.p(u, q[0], q[1])).collect();
            p.push(w.p(u, -0.02, z - 0.5));
            let mut r = p.clone();
            r.reverse();
            if s < 0.0 { std::mem::swap(&mut p, &mut r) }
            self.m.poly(m, &p);
            let r: Vec<V3> = r.iter().map(|q| add(*q, [-s * w.d[0] * 0.05, -s * w.d[1] * 0.05, 0.0])).collect();
            self.m.poly(m, &r);
        }
    }
    /// raised picture of the trade: 0 cup 1 fish 2 scissors 3 ice cream 4 hat
    #[allow(clippy::too_many_arguments)]
    fn icon(&mut self, w: &Wall, u: f64, z: f64, off: f64, s: f64, kind: usize, m: &str) {
        let f = |g: &mut Self, p: &[V2], o: f64| { let q: Vec<V3> = p.iter().map(|q| w.p(u + q[0] * s, off + o, z + q[1] * s)).collect(); g.m.poly(m, &q) };
        match kind {
            0 => {
                f(self, &[[-0.34, 0.3], [-0.26, -0.24], [0.2, -0.24], [0.28, 0.3]], 0.0);
                f(self, &[[-0.5, -0.42], [0.44, -0.42], [0.44, -0.32], [-0.5, -0.32]], 0.0);
                self.ringface(m, w, u + 0.3 * s, z + 0.08 * s, off, 0.11 * s, 0.21 * s, 6, -PI / 2.0, PI / 2.0)
            }
            1 => {
                let p: Vec<V2> = (0..10).map(|i| { let t = 2.0 * PI * i as f64 / 10.0; [0.1 + 0.44 * t.cos(), 0.27 * t.sin()] }).collect();
                f(self, &p, 0.0);
                f(self, &[[-0.62, -0.3], [-0.24, 0.0], [-0.62, 0.3]], 0.0)
            }
            2 => for q in [-1.0, 1.0] {
                self.ringface(m, w, u - 0.32 * s, z + q * 0.22 * s, off, 0.1 * s, 0.2 * s, 8, 0.0, 2.0 * PI);
                let mut p = vec![[-0.2, -q * 0.16 - 0.04], [0.6, q * 0.2], [-0.17, -q * 0.16 + 0.09]];
                if area(&p) <= 0.0 { p.reverse() }
                f(self, &p, 0.01 * (q + 1.0))
            },
            3 => {
                f(self, &[[-0.2, -0.02], [0.0, -0.52], [0.2, -0.02]], 0.0);
                let p: Vec<V2> = (0..8).map(|i| { let t = PI * i as f64 / 7.0; [0.27 * (t - 0.2).cos(), 0.02 + 0.4 * t.sin()] }).collect();
                f(self, &p, 0.0)
            }
            _ => { f(self, &[[-0.5, -0.28], [0.5, -0.28], [0.5, -0.16], [-0.5, -0.16]], 0.0); f(self, &[[-0.28, -0.12], [0.28, -0.12], [0.24, 0.3], [-0.24, 0.3]], 0.0) }
        }
    }
    /// a shop's own name board straight over its window: a plain colour in a white frame, where the game writes the name
    fn fascia(&mut self, w: &Wall, a: f64, b: f64, k: usize) {
        let (z0, z1) = (self.gh - 0.62, self.gh - 0.03);
        self.slab(w, "White", a, b, -0.2, 0.17, z0, z1, "teu");
        let (l, h) = (b - a - 0.14, z1 - z0 - 0.12);
        self.face(w, BOARD[k % 5], a + 0.07, b - 0.07, 0.2, z0 + 0.06, z1 - 0.06);
        if self.m.near() { // its edges
            let (p, z2, z3, m) = (|u, o, z| w.p(u, o, z), z0 + 0.06, z1 - 0.06, BOARD[k % 5]);
            let (x0, x1) = (a + 0.07, b - 0.07);
            self.m.quad(m, p(x0, 0.2, z3), p(x1, 0.2, z3), p(x1, 0.17, z3), p(x0, 0.17, z3));
            self.m.quad(m, p(x1, 0.2, z2), p(x1, 0.17, z2), p(x1, 0.17, z3), p(x1, 0.2, z3));
            self.m.quad(m, p(x0, 0.17, z2), p(x0, 0.2, z2), p(x0, 0.2, z3), p(x0, 0.17, z3));
        }
        if l >= 1.6 { let c = w.p((a + b) / 2.0, 0.2, (z0 + z1) / 2.0); self.info.boards.push(Board { x: c[0], y: c[1], z: c[2], face: w.o[1].atan2(w.o[0]), w: l, h }) }
    }
    /// round sign on an arm, square to the street
    fn blade(&mut self, w: &Wall, u: f64, k: usize) {
        if self.m.l > 0 { return }
        let (z, r) = (self.gh - 0.62, 0.4);
        let c = 0.32 + r;
        self.m.obox("Metal", w.p(u, c / 2.0, z + r + 0.02), up3(w.o), [-w.o[1], w.o[0], 0.0], UP, c, 0.06, 0.06, "");
        let f = BOARD[(k + 1) % 5];
        let f = if f == "White" { "Accent" } else { f };
        let o3 = w.q(u, c);
        for s in [-1.0, 1.0] {
            let o = [s * w.d[0], s * w.d[1]];
            let v = Wall::new([o3[0] + o[0] * 0.06, o3[1] + o[1] * 0.06], [-o[1], o[0]], o, 0.0);
            self.ringface("White", &v, 0.0, z, 0.0, r - 0.06, r, 14, 0.0, 2.0 * PI);
            self.ringface(f, &v, 0.0, z, 0.0, 0.0, r - 0.06, 14, 0.0, 2.0 * PI);
            self.icon(&v, 0.0, z, 0.02, 0.5, (k + 1) % 5, "White");
        }
        for i in 0..14 {
            let (a, b) = (2.0 * PI * i as f64 / 14.0, 2.0 * PI * (i + 1) as f64 / 14.0);
            let q = |t: f64, e: f64| w.p(u + e, c + r * t.cos(), z + r * t.sin());
            self.m.quad("White", q(a, 0.06), q(a, -0.06), q(b, -0.06), q(b, 0.06));
        }
    }
    /// things in the window
    fn goods(&mut self, w: &Wall, u: f64, o: f64, z: f64, k: usize, i: usize) {
        if self.m.l > 0 { return }
        let [x, y] = w.q(u, o);
        let m = ["Fabric", "White", "Accent", "Deck"][(k + i) % 4];
        let m = if matches!(k % 5, 2 | 4) && m == "White" { "Strip" } else { m };
        let m2 = ["White", "Accent", "Fabric", "White"][(k + i) % 4];
        let (ax, ay) = (up3(w.d), [-w.o[0], -w.o[1], 0.0]);
        match k % 5 {
            2 | 4 => { // a dress on a stand
                self.lathe(&["White"], x, y, z, &[[0.04, 0.0], [0.04, 0.42]], 3, false);
                self.lathe(&[m, m, "White"], x, y, z + 0.4, &[[0.27, 0.0], [0.12, 0.5], [0.2, 0.84], [0.06, 0.94]], if self.big { 5 } else { 7 }, false);
                self.lathe(&["White"], x, y, z + 1.3, &[[0.05, 0.0], [0.1, 0.12], [0.06, 0.28]], 5, true)
            }
            0 => { self.lathe(&["White"], x, y, z, &[[0.05, 0.0], [0.05, 0.42]], 4, false); self.lathe(&[if m != "White" { m } else { "Fabric" }], x, y, z + 0.42, &[[0.34, 0.0], [0.2, 0.26]], 7, true) }
            1 => {
                self.m.obox("Deck", [x, y, z], ax, ay, UP, 0.62, 0.45, 0.4, "");
                for e in [-1.0, 1.0] { let q = w.q(u + e * 0.17, o); self.lathe(&[if m != "Deck" { m } else { "Fabric" }], q[0], q[1], z + 0.4, &[[0.13, 0.0], [0.13, 0.16], [0.05, 0.26]], 5, true) }
            }
            _ => { let h = 0.5 + 0.25 * (i % 2) as f64; self.m.obox(m, [x, y, z], ax, ay, UP, 0.5, 0.4, h, ""); self.lathe(&[m2], x, y, z + h, &[[0.17, 0.0], [0.08, 0.32]], 6, true) }
        }
    }
    fn lamp(&mut self, w: &Wall, u: f64, z: f64, off: f64) {
        if self.m.l > 0 { return }
        self.slab(w, "Metal", u - 0.05, u + 0.05, off, off + 0.2, z - 0.05, z + 0.05, "teu");
        let q = w.q(u, off + 0.24);
        self.lathe(&["Metal", "Glow", "Glow", "Metal"], q[0], q[1], z - 0.3, &[[0.06, 0.0], [0.13, 0.06], [0.15, 0.3], [0.13, 0.52], [0.05, 0.62]], 6, true)
    }
    fn pier(&mut self, w: &Wall, u: f64) {
        let (a, b) = ((u - 0.36).max(0.0), (u + 0.36).min(w.l));
        self.slab(w, "Accent", a, b, -1.7, -0.04, 0.0, self.gh, "e");
        if self.m.near() { self.slab(w, "Pave", a - 0.05, b + 0.05, -1.6, 0.02, 0.0, 0.28, "te") }
    }
    /// a white trough along a wall with a clipped hedge in it
    #[allow(clippy::too_many_arguments)]
    fn hedge(&mut self, w: &Wall, u0: f64, u1: f64, w0: f64, w1: f64, z: f64, h: f64) {
        self.slab(w, "White", u0, u1, w0, w1, z, z + h, "teb");
        if self.m.l == 2 { self.face(w, "White", u0, u1, w1, z, z + h) }
        let (a, b) = (w.q(u0 + 0.09, w0 + 0.05), w.q(u1 - 0.09, w1 - 0.05));
        let r = rect(a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1]));
        self.clipped(&r, z + h, 0.46);
    }
    /// clipped green on a plan: upright sides, a soft shoulder, a flat top
    fn clipped(&mut self, p: &[V2], z: f64, h: f64) {
        if self.m.l == 2 { self.m.loft("Hedge", p, p, z - 0.1, z + h); self.flat("Hedge", p, z + h); return }
        let t = grow(p, -0.1);
        self.m.loft("Hedge", p, p, z, z + h - 0.09);
        self.m.loft("Hedge", p, &t, z + h - 0.09, z + h);
        self.flat("Hedge", &t, z + h);
    }
    /// a shop between two piers: open lit windows with goods on show, their sills curving in to a set back door
    fn shop(&mut self, w: &Wall, u0: f64, u1: f64, k: usize) {
        let gh = self.gh;
        let (a, b, f, bk, dp, hz) = (u0 + 0.36, u1 - 0.36, -0.12, -1.12, -1.4, gh - 0.85);
        let l = b - a;
        let one = l < 3.3;
        let (wd, r) = if one { (1.05, 0.22) } else { (1.35, 0.45) };
        let odd = k % 2 == 1;
        let c = if one { if odd { a + wd / 2.0 } else { b - wd / 2.0 } } else { (a + b) / 2.0 + if l > 6.0 { 0.0 } else { l * 0.12 * if odd { 1.0 } else { -1.0 } } };
        let base = ["Accent", "Strip", "Accent", "Fabric", "Strip"][k % 5];
        let t = w.q(c, dp);
        self.info.doors.push(t);
        if self.m.l == 1 { // sill, lit room, door, transom
            self.slab(w, base, a, b, bk, f, 0.0, 0.58, "t");
            self.face(w, "Lit", a, b, bk, 0.58, hz + 0.1);
            self.glass(w, c - wd / 2.0, c + wd / 2.0, bk + 0.05, 0.58, gh);
            self.glass(w, a, b, f, hz, gh - 0.58);
        }
        let has = |s: f64| (if s < 0.0 { c - a } else { b - c }) > wd / 2.0 + r + 0.1;
        for s in [-1.0, 1.0] {
            if !has(s) || !self.m.near() { continue }
            let (e, h) = (if s < 0.0 { a } else { b }, c + s * wd / 2.0);
            let mut p: Vec<V2> = vec![[e, f], [h + s * r, f]];
            p.extend((1..=3).map(|i| { let t = PI / 2.0 * i as f64 / 3.0; [h + s * r - s * r * t.sin(), f - r + r * t.cos()] }));
            p.push([h, bk]);
            if s > 0.0 { p.reverse() }
            let run = (h + s * r - e).abs();
            let x = |p: V2, z: f64| w.p(p[0], p[1], z);
            for q in p.windows(2) {
                let (p0, p1) = (q[0], q[1]);
                let d = hyp(p0, p1);
                if d < 0.02 { continue }
                let n = [(p0[1] - p1[1]) / d, (p1[0] - p0[0]) / d];
                let g = |p: V2, o: f64| [p[0] + n[0] * o, p[1] + n[1] * o];
                for (m, z0, z1, o) in [(base, 0.05, 0.5, 0.0), ("White", 0.5, 0.58, 0.05), ("Metal", hz, hz + 0.08, 0.0), ("Glass", hz + 0.08, gh, 0.0)] {
                    self.m.quad_uv(m, x(g(p0, o), z0), x(g(p1, o), z0), x(g(p1, o), z1), x(g(p0, o), z1), [[p0[0], z0], [p0[0] + d, z0], [p0[0] + d, z1], [p0[0], z1]], [w.l, self.h])
                }
                self.m.quad("White", x(g(p0, 0.05), 0.58), x(g(p1, 0.05), 0.58), x(g(p1, -0.03), 0.58), x(g(p0, -0.03), 0.58));
            }
            if s < 0.0 { p.push([a, bk]) } else { p.insert(0, [b, bk]) }
            let mut q: Vec<V2> = (0..p.len()).filter(|&i| i == 0 || hyp(p[i], p[i - 1]) > 0.01).map(|i| p[i]).collect();
            if area(&q) >= 0.0 { q.reverse() } // (u, outward) is left handed: turn it so the floor looks up
            let up: Vec<V3> = q.iter().map(|p| x(*p, 0.56)).collect();
            self.m.poly("Deck", &up);
            let dn: Vec<V3> = q.iter().rev().map(|p| x(*p, hz + 0.02)).collect();
            self.m.poly("Glow", &dn);
            let (x0, x1) = sorted(e, h);
            self.face(w, "Lit", x0, x1, bk, 0.5, hz + 0.05);
            self.slab(w, "White", x0 + 0.1, x1 - 0.1, bk, bk + 0.26, 1.62, 1.68, "tu");
            let mm = cnt(run / 1.7).max(1);
            for i in 0..=mm { let u = e - s * (run * i as f64 / mm as f64); self.slab(w, "Metal", u - 0.025, u + 0.025, f - 0.05, f + 0.03, 0.58, hz, "e") }
            let ng = ((run / 0.95) as usize).min(if self.vol < 20000.0 { 3 } else { 2 }).max(1);
            for i in 0..ng { self.goods(w, e - s * run * (i as f64 + 0.5) / ng as f64, -0.62, 0.56, k, i) }
            for i in 0..ng { let q = w.q(e - s * run * (i as f64 + 0.8) / ng as f64, bk + 0.13); self.lathe(&[["Accent", "Fabric", "Trim"][(i + k) % 3]], q[0], q[1], 1.68, &[[0.12, 0.0], [0.06, 0.34]], 5, true) }
        }
        if self.m.near() { for s in [-1.0, 1.0] { // side of the door recess
            let h = c + s * wd / 2.0;
            let (p, q) = (w.p(h, if has(s) { bk } else { -0.1 }, 0.05), w.p(h, dp, 0.05));
            let up = |p: V3| [p[0], p[1], gh];
            if s < 0.0 { self.m.quad("Wall", p, q, up(q), up(p)) } else { self.m.quad("Wall", q, p, up(p), up(q)) }
        }
        }
        if self.m.near() { self.door(w, c, dp, wd - 0.18, hz - 0.1, gh, 1); self.slab(w, "Pave", c - wd / 2.0, c + wd / 2.0, dp, -0.02, 0.04, 0.1, "te") }
        self.fascia(w, u0 + 0.3, u1 - 0.3, k);
        let (t, zr, out) = (k % 4, gh - 0.64, if gh > 3.2 { 1.1 } else { 0.95 });
        let both = [(a - 0.08, c - wd / 2.0 - 0.15), (c + wd / 2.0 + 0.15, b + 0.08)];
        let one = [(a - 0.08, b + 0.08)];
        for &(x0, x1) in if l < 6.5 || t == 1 { &one[..] } else { &both[..] } {
            if t == 2 && self.m.l == 2 { self.cloth.push((*w, x0, x1, zr, 0.75, "White")) }
            else if t == 2 { self.slab(w, "White", x0, x1, -0.05, 0.75, zr - 0.13, zr, "teu"); self.slab(w, "Accent", x0, x1, 0.75, 0.78, zr - 0.13, zr, "teu") }
            else { self.awning(w, x0, x1, zr, out, if t == 1 { "Accent" } else { "Fabric" }, t == 3) }
        }
    }
    /// the service side: a panel with a high strip window, the shutter, or the staff door
    fn back(&mut self, w: &Wall, a: f64, b: f64, kind: u8) {
        let gh = self.gh;
        if self.m.l == 1 { // panel or shutter, and the strip window
            let top = if kind == 1 { 2.55 } else { gh - 1.05 };
            if kind != 1 { self.face(w, "Accent", a, b, -0.1, 0.0, 0.55) }
            self.face(w, if kind == 1 { "Metal" } else { "Wall" }, a, b, -0.16, if kind == 1 { 0.0 } else { 0.55 }, top);
            if kind == 1 { self.face(w, "Wall", a, b, -0.1, top, gh); self.slab(w, "White", a - 0.15, b + 0.15, -0.1, 0.6, 2.62, 2.78, "te") } else { self.glass(w, a, b, -0.3, top, gh) }
            return
        }
        if kind == 1 {
            self.face(w, "Metal", a, b, -0.5, 0.05, 2.55);
            for z in [0.4, 0.8, 1.2, 1.6, 2.0] { self.slab(w, "Smoke", a, b, -0.5, -0.45, z, z + 0.05, "tu") }
            self.slab(w, "Wall", a, b, -0.6, -0.1, 2.55, gh, "u");
            self.slab(w, "White", a - 0.15, b + 0.15, -0.1, 0.6, 2.62, 2.78, "teu");
            self.slab(w, "Accent", a - 0.15, b + 0.15, 0.6, 0.63, 2.62, 2.78, "teu");
            return
        }
        if kind == 2 {
            let c = (a + b) / 2.0;
            self.slab(w, "Wall", a, c - 0.75, -0.6, -0.12, 0.0, gh, "e");
            self.slab(w, "Wall", c + 0.75, b, -0.6, -0.12, 0.0, gh, "e");
            self.door(w, c, -0.55, 1.3, 2.3, gh, 1);
            self.slab(w, "White", c - 1.0, c + 1.0, -0.12, 0.55, 2.5, 2.64, "teu");
            self.slab(w, "Accent", c - 1.0, c + 1.0, 0.55, 0.58, 2.5, 2.64, "teu");
            self.lamp(w, (c + 1.05).min(b - 0.1), 2.1, -0.12);
            return
        }
        self.slab(w, "Accent", a, b, -0.4, -0.1, 0.0, 0.55, "t");
        self.face(w, "Wall", a, b, -0.16, 0.55, gh - 1.15);
        self.slab(w, "White", a, b, -0.4, -0.08, gh - 1.15, gh - 1.05, "tu");
        self.glass(w, a, b, -0.34, gh - 1.05, gh);
        let k = cnt((b - a) / 1.05).max(2);
        for q in 1..k { let x = a + (b - a) * q as f64 / k as f64; self.slab(w, "White", x - 0.04, x + 0.04, -0.34, -0.24, gh - 1.05, gh, "e") }
    }
    /// quads between two open lines of plan points
    fn strip(&mut self, m: &str, a: &[V2], b: &[V2], za: f64, zb: f64) { for i in 0..a.len() - 1 { self.m.quad(m, at(a[i], za), at(a[i + 1], za), at(b[i + 1], zb), at(b[i], zb)) } }
    /// curved shop window on corner i between two of its points; `wide`: one end keeps clear of a door opening
    fn show(&mut self, rg: &Ring, i: usize, j0: usize, j1: usize, wide: bool) {
        if j1 <= j0 { return }
        let a = &rg.arcs[i];
        let gh = self.gh;
        let v: Vec<P4> = rg.v[a.i0 + j0..=a.i0 + j1].to_vec();
        let p = |o: f64| -> Vec<V2> { v.iter().map(|p| [p[0] + p[2] * o, p[1] + p[3] * o]).collect() };
        let hz = gh - 0.85;
        let s: Vec<Seg> = v.windows(2).map(|q| seg(q[0], q[1])).collect();
        let mut b = p(-1.12);
        if wide {
            let f = rg.arcwall(i, 0.5);
            let x = if j0 == 0 { v.len() - 1 } else { 0 };
            let u = (v[x][0] - f.a[0]) * f.d[0] + (v[x][1] - f.a[1]) * f.d[1];
            let o = (b[x][0] - f.a[0]) * f.o[0] + (b[x][1] - f.a[1]) * f.o[1];
            b[x] = f.q(u, o);
        }
        self.belt(&s, &["Accent", "White"], &[[-0.12, 0.0], [-0.12, 0.5], [-0.05, 0.5], [-0.05, 0.58], [-0.2, 0.58]]);
        if self.m.l > 0 {
            self.strip("Lit", &b, &b, 0.5, hz + 0.1);
            self.strip("Deck", &p(-0.15), &b, 0.56, 0.56);
            self.gbelt(&s, rg.len, -0.12, hz, -0.12, gh - 0.58);
            self.belt(&s, &["Accent"], &[[0.2, gh - 0.6], [0.2, gh - 0.06]]);
            return
        }
        self.belt(&s, &["White"], &[[-0.1, 0.24], [-0.1, 0.31]]);
        self.strip("Deck", &p(-0.15), &b, 0.56, 0.56);
        self.strip("Lit", &b, &b, 0.5, hz + 0.05);
        self.strip("Glow", &b, &p(-0.12), hz + 0.02, hz + 0.02);
        self.belt(&s, &["Metal"], &[[-0.08, hz], [-0.08, hz + 0.08]]);
        self.gbelt(&s, rg.len, -0.12, hz + 0.08, -0.12, gh - 0.58);
        self.belt(&s, &["White", "Accent", "White"], &[[-0.2, gh - 0.6], [0.2, gh - 0.6], [0.2, gh - 0.06], [-0.1, gh - 0.04]]);
        self.belt(&s, &["White"], &[[0.22, gh - 0.35], [0.22, gh - 0.29]]);
        let n = v.len() - 1;
        let st = if a.r * PI / 2.0 / (a.k as f64) < 1.0 { 2 } else { 1 };
        for q in (0..=n).step_by(st) { let w = rg.arcwall(i, (j0 + q) as f64 / a.k as f64); self.slab(&w, "Metal", -0.025, 0.025, -0.17, -0.09, 0.58, hz, "e") }
        for q in (1..n).step_by(2) { let w = rg.arcwall(i, (j0 + q) as f64 / a.k as f64); self.goods(&w, 0.0, -0.6, 0.56, if j0 > 0 { 0 } else { 3 }, q) }
    }
    /// the way in at the round corner: the glass breaks for a deep porch between two round jambs
    fn entrance(&mut self, rg: &Ring, i: usize, j0: usize) {
        let gh = self.gh;
        let (v, p) = (rg.arcwall(i, 0.5), rg.v[rg.arcs[i].i0 + j0]);
        let h = ((p[0] - v.a[0]) * v.d[0] + (p[1] - v.a[1]) * v.d[1]).abs();
        let o = (p[0] - v.a[0]) * v.o[0] + (p[1] - v.a[1]) * v.o[1];
        let g = o - 1.35;
        self.info.doors.insert(0, v.q(0.0, g));
        if self.m.l > 0 { return }
        for s in [-1.0, 1.0] {
            let [x, y] = v.q(s * h, o - 0.16);
            self.lathe(&["White"], x, y, 0.0, &[[0.25, 0.0], [0.25, gh]], 12, false);
            self.lathe(&["Accent"], x, y, 0.0, &[[0.3, 0.0], [0.3, 0.55], [0.25, 0.58]], 12, false);
            let (a, b) = (v.q(s * h, o - 0.2), v.q(s * h, g));
            let (a, b) = if s < 0.0 { (a, b) } else { (b, a) };
            self.m.quad("Wall", at(a, 0.0), at(b, 0.0), at(b, gh), at(a, gh));
        }
        self.slab(&v, "White", -h, h, g - 0.2, g + 0.02, gh - 0.12, gh, "eu");
        let wd = (2.0 * h - 0.5).min(2.3);
        self.door(&v, 0.0, g, wd, 2.4, gh - 0.1, 2);
        if h - wd / 2.0 > 0.12 { for s in [-1.0, 1.0] { let (x0, x1) = sorted(s * wd / 2.0, s * h); self.glass(&v, x0, x1, g - 0.02, 0.05, gh - 0.1); self.slab(&v, "Metal", x0, x1, g - 0.02, g + 0.06, 0.05, 0.28, "t") } }
        let c: Vec<V3> = [[-h + 0.3, g + 0.25], [-h + 0.3, o - 0.35], [h - 0.3, o - 0.35], [h - 0.3, g + 0.25]].iter().map(|q| v.p(q[0], q[1], gh - 0.03)).collect();
        self.m.poly("Glow", &c);
        self.slab(&v, "Pave", -h, h, g, o - 0.1, 0.04, 0.09, "te");
    }
    /// The street level from afar: coloured foot, dark or lit glass over it, awnings or hedges along the streets.
    fn floor_far(&mut self, rg: &Ring, street: &[usize]) {
        let (gh, n) = (self.gh, rg.arcs.len());
        for (k, s) in &rg.els {
            if rg.low(*k, 0) > 0 { continue }
            let (on, _) = match *k { W(i) => (street.contains(&i), true), A(i) => (street.contains(&i) || street.contains(&((i + n - 1) % n)) || rg.arcs[i].big, false) };
            if !on { self.belt(s, &["Accent", "WhiteF"], &[[-0.05, 0.0], [-0.05, 0.65], [-0.1, gh - 0.95]]); self.gbelt(s, rg.len, -0.1, gh - 0.95, -0.1, gh);
                if let W(i) = *k { if let Some(w) = rg.walls[i].filter(|w| !w.tight) { for j in 0..=w.n { let u = j as f64 * w.b; self.face(&w, "Accent", (u - 0.36).max(0.0), (u + 0.36).min(w.l), 0.0, 0.0, gh) } } }
                continue
            }
            match self.ground {
                2 => {
                    self.belt(s, &["Accent", "ShopF"], &[[-0.1, 0.0], [-0.1, 0.6], [-0.6, gh - 0.8]]);
                    self.belt(s, &["Accent"], &[[0.1, gh - 0.8], [0.1, gh]]);
                }
                g => {
                    let w = match *k { W(i) => rg.walls[i].filter(|w| !w.tight), _ => None };
                    let Some(w) = w else { self.belt(s, &["Accent"], &[[-0.1, 0.0], [-0.1, 0.45], [-0.6, 0.5]]); self.gbelt(s, rg.len, -0.6, 0.5, -0.6, gh);
                        if let (1, A(i)) = (g, *k) { if rg.arcs[i].big { for (a, b) in [(0.0, 0.25), (0.75, 1.0)] { let e = rg.arcsegs(i, a, b); self.belt(&e, &["BlockF"], &[[-0.3, 0.4], [-0.3, gh]]) } } }
                        continue
                    };
                    self.belt(s, &["Accent"], &[[-0.1, 0.0], [-0.1, 0.3], [-0.5, 0.35], [-0.5, gh]]);
                    for j in 0..w.n {
                        let (a, b) = (j as f64 * w.b + 0.36, (j + 1) as f64 * w.b - 0.36);
                        if g == 1 && j % 2 == 1 { self.face(&w, "BlockF", a, b, -0.4, 0.4, gh); continue }
                        self.glass(&w, a, b, -0.4, 0.3, gh); let c = (a + b) / 2.0; self.face(&w, "White", c - 0.14, c + 0.14, -0.35, 0.3, gh);
                        if g == 1 || w.o[1] > -0.5 { self.face(&w, "White", a, b, 0.0, 0.05, 0.55); self.m.quad("Leaf", w.p(a, 0.05, 0.5), w.p(b, 0.05, 0.5), w.p(b, -0.3, 0.95), w.p(a, -0.3, 0.95)) }
                    }
                }
            }
        }
    }
    /// The street level of a ring. `street`: the walls on a street; `prow`: the round corners with an entrance;
    /// `mid` = (wall, first bay, bays) keeps bays clear for a frontispiece.
    fn floor0(&mut self, rg: &Ring, street: &[usize], prow: &[usize], mid: Option<(usize, i64, i64)>, skip: &[(usize, i64)], service: bool) {
        let gh = self.gh;
        if self.m.l == 2 { self.floor_far(rg, street) }
        let mark = (self.m.polys.len(), self.m.pts.len());
        let mut k = 0;
        let mut sv: Vec<u8> = if service { vec![1, 2] } else { vec![] };
        for (i, w) in rg.walls.iter().enumerate() {
            if rg.low(W(i), 0) > 0 { continue }
            let Some(w) = w.filter(|w| !w.tight) else {
                if let Some((p, q, l)) = rg.wseg(i) {
                    let d = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
                    let v = Wall::new([p[0], p[1]], d, [d[1], -d[0]], l);
                    self.slab(&v, "Wall", 0.0, l, -1.7, -0.06, 0.0, gh, "e");
                    self.slab(&v, "Accent", 0.0, l, -1.7, -0.02, 0.0, 0.55, "te"); // too narrow for a bay: a plain pier
                }
                continue
            };
            let on = street.contains(&i);
            let gone = |j: i64| mid.is_some_and(|m| m.0 == i && m.1 <= j && j < m.1 + m.2) || skip.contains(&(i, j));
            if on && self.ground == 2 {
                let mut j = 0;
                while j < w.n {
                    if gone(j) { j += 1; continue }
                    let mut e = j;
                    while e < w.n && !gone(e) { e += 1 }
                    self.pier(&w, j as f64 * w.b);
                    for (q, x) in units(e - j, k).into_iter().enumerate() {
                        self.shop(&w, j as f64 * w.b, (j + x) as f64 * w.b, k);
                        j += x;
                        self.pier(&w, j as f64 * w.b);
                        k += 1;
                        if q % 2 == 0 && j < e { self.blade(&w, j as f64 * w.b, k) }
                    }
                }
                continue
            }
            for j in 0..=w.n {
                if gone(j) && gone(j - 1) { continue }
                self.pier(&w, j as f64 * w.b);
                if on { self.lamp(&w, (j as f64 * w.b).max(0.2).min(w.l - 0.2), 2.3, -0.04) }
            }
            let mut order: Vec<i64> = (0..w.n).filter(|j| !gone(*j)).collect();
            order.sort_by_key(|j| (j - w.n / 2).abs());
            let mut job = vec![0u8; w.n as usize];
            if !on && w.b > 2.2 { for j in order.iter().take(2) { if !sv.is_empty() { job[*j as usize] = sv.remove(0) } } }
            for j in 0..w.n {
                if gone(j) { continue }
                let (a, b) = (j as f64 * w.b + 0.36, (j + 1) as f64 * w.b - 0.36);
                if !on { self.back(&w, a, b, job[j as usize]); continue }
                let hotel = self.ground == 1;
                if hotel && j % 2 == 1 { self.blockflat(&w, a, b, -0.42, 0.55, gh, 0.42); self.slab(&w, "Accent", a, b, -0.6, -0.34, 0.0, 0.55, "t"); continue }
                let g = if hotel { -0.95 } else { -0.7 };
                self.glass(&w, a, b, g, 0.12, gh);
                self.slab(&w, "White", a, b, g - 0.05, g + 0.12, 0.0, 0.2, "t");
                let m = cnt((b - a) / if hotel { 1.3 } else { 0.95 }).max(2);
                for q in 1..m { let x = a + (b - a) * q as f64 / m as f64; self.slab(&w, "White", x - 0.045, x + 0.045, g, g + 0.12, 0.2, gh, "e") }
                self.slab(&w, "White", a, b, g, g + 0.1, 2.4, 2.5, "tu");
                if hotel || w.o[1] > -0.5 { self.hedge(&w, a + 0.12, b - 0.12, if hotel { -0.78 } else { -0.55 }, -0.12, 0.05, 0.55) }
            }
        }
        for (i, c) in rg.arcs.iter().enumerate() {
            if rg.low(A(i), 0) > 0 { continue }
            let (s, n) = (rg.arcsegs(i, 0.0, 1.0), c.k);
            let way = prow.contains(&i);
            let turn = c.r * PI / 2.0;
            if way || c.big {
                if self.ground == 2 {
                    if way && self.m.l > 0 { self.show(rg, i, 0, n, false); let q = rg.f(); self.entrance(q, i, q.arcs[i].k / 2 - 2) } else if way { self.show(rg, i, 0, n / 2 - 2, true); self.show(rg, i, n / 2 + 2, n, true); self.entrance(rg, i, n / 2 - 2) } else { self.show(rg, i, 0, n, false) }
                    continue
                }
                let off = -1.25;
                self.gbelt(&s, rg.len, off, 0.12, off, gh);
                self.belt(&s, &["White"], &[[off + 0.12, 0.0], [off + 0.12, 0.2], [off, 0.2]]);
                self.belt(&s, &["White"], &[[off, 2.4], [off + 0.1, 2.4], [off + 0.1, 2.5], [off, 2.5]]);
                let kk = cnt(turn / 1.2).max(3);
                if self.ground == 1 {
                    for (t0, t1) in [(0.0, 0.24), (0.76, 1.0)] {
                        let e = rg.arcsegs(i, t0, t1);
                        self.block(&e, -0.5, 0.5, gh);
                        self.belt(&e, &["Accent"], &[[-0.42, 0.0], [-0.42, 0.5], [-0.5, 0.5]]);
                        let v = rg.arcwall(i, cnt(if t0 == 0.0 { t1 } else { t0 } * n as f64) as f64 / n as f64);
                        let [x, y] = v.q(0.0, -0.72);
                        self.lathe(&["White"], x, y, 0.0, &[[0.3, 0.0], [0.3, gh]], 12, false);
                        self.lathe(&["Pave"], x, y, 0.0, &[[0.36, 0.0], [0.36, 0.28], [0.3, 0.28]], 12, false);
                    }
                } else {
                    for t in [0.2, 0.8] {
                        let [x, y] = rg.arcwall(i, t).q(0.0, -0.5);
                        self.lathe(&["White"], x, y, 0.0, &[[0.27, 0.0], [0.27, gh]], 12, false);
                        self.lathe(&["Accent"], x, y, 0.0, &[[0.33, 0.0], [0.33, 0.9], [0.27, 0.95]], 12, false);
                    }
                }
                for q in 1..kk {
                    let t = q as f64 / kk as f64;
                    if way && (t - 0.5).abs() * c.r * PI / 2.0 < 1.4 { continue }
                    let v = rg.arcwall(i, t);
                    self.slab(&v, "White", -0.05, 0.05, off, off + 0.12, 0.2, gh, "e");
                }
                if way {
                    let v = rg.arcwall(i, 0.5);
                    self.info.doors.insert(0, v.q(0.0, off + 0.14));
                    self.door(&v, 0.0, off + 0.14, 2.2, 2.4, gh, 2);
                    for s in [-1.3, 1.3] { self.slab(&v, "White", s - 0.12, s + 0.12, off - 0.6, off + 0.34, 0.0, gh, "e") }
                    self.slab(&v, "White", -1.42, 1.42, off - 0.3, off + 0.4, 2.5, 2.62, "teu");
                }
            } else if c.r < 1.0 {
                self.belt(&s, &["Accent", "Accent", "Wall"], &[[-0.02, 0.0], [-0.02, 0.55], [-0.06, 0.55], [-0.06, gh]])
            } else if !(street.contains(&((i + rg.arcs.len() - 1) % rg.arcs.len())) || street.contains(&i)) {
                self.belt(&s, &["Accent", "Accent", "Wall", "White", "White"], &[[-0.1, 0.0], [-0.1, 0.55], [-0.16, 0.55], [-0.16, gh - 1.15], [-0.08, gh - 1.12], [-0.34, gh - 1.05]]);
                self.gbelt(&s, rg.len, -0.34, gh - 1.05, -0.34, gh);
                for q in (2..n).step_by(2) { let v = rg.arcwall(i, q as f64 / n as f64); self.slab(&v, "White", -0.04, 0.04, -0.34, -0.24, gh - 1.05, gh, "e") }
            } else {
                self.block(&s, -0.34, 0.55, gh);
                self.belt(&s, &["Accent"], &[[-0.1, 0.0], [-0.1, 0.55], [-0.34, 0.55]])
            }
        }
        if self.m.l == 2 { let m = &mut *self.m; m.polys.truncate(mark.0); m.pts.truncate(mark.1); m.uv.truncate(mark.1); // that was only for the doors, the signs and the awnings
            for (w, a, b, z, o, m) in std::mem::take(&mut self.cloth) {
                self.m.quad(m, w.p(a, o, z - 0.38), w.p(b, o, z - 0.38), w.p(b, 0.0, z), w.p(a, 0.0, z));
                self.face(&w, m, a, b, o, z - 0.56, z - 0.38)
            }
        }
    }
    /// the round canopy: coloured rim, lit from below, glass lenses let into the top
    fn canopy(&mut self, x: f64, y: f64, r: f64, z: f64, slim: bool) {
        let rim = if slim { [[r * 0.3, 0.02], [r - 0.18, 0.0], [r - 0.02, 0.06], [r, 0.24], [r - 0.1, 0.32], [r - 0.5, 0.36]] } else { [[r * 0.3, 0.02], [r - 0.18, 0.0], [r - 0.02, 0.08], [r, 0.36], [r - 0.1, 0.5], [r - 0.5, 0.56]] };
        if self.m.l > 0 { self.lathe(&["Accent", "White"], x, y, z, &rim[2..], 24, true); return }
        self.lathe(&["Trim", "White", "Accent", "White", "White"], x, y, z, &rim, 32, true);
        self.down("Trim", &round(x, y, r * 0.3, 32), z + 0.02);
        let n = if slim { 6 } else { 10 };
        for i in 0..n { let t = 2.0 * PI * i as f64 / n as f64; self.down("Glow", &round(x + t.cos() * r * 0.7, y + t.sin() * r * 0.7, 0.15, 8), z - 0.02) }
        let (m, s) = if slim { (6, 0.24) } else { (8, 0.36) };
        for i in 0..m {
            let t = 2.0 * PI * i as f64 / m as f64;
            let (a, b, h) = (x + t.cos() * r * 0.6, y + t.sin() * r * 0.6, z + if slim { 0.35 } else { 0.55 });
            self.lathe(&["Metal"], a, b, h, &[[s, 0.0], [s * 0.75, 0.07]], 8, false);
            self.disc("Block", a, b, h + 0.05, s * 0.78, 8);
        }
    }
    /// A slim slab beside a tall fin. mode 0: a column of portholes; 1: portholes and a glass block stair window (long
    /// fronts); 2, the back stair: a glass block window only. Returns its plan.
    #[allow(clippy::too_many_arguments)]
    fn stairtower(&mut self, w: &Wall, u: f64, wd: f64, dp: f64, z1: f64, face: f64, side: f64, mode: u8) -> Vec<V2> {
        let (a, b, q) = (u - wd / 2.0, u + wd / 2.0, 0.55);
        let plan = |n: i32| {
            let mut c = vec![];
            for cu in [a + q, b - q] { for co in [face - q, -dp + q] { for i in 0..n { let t = 2.0 * PI * i as f64 / n as f64; c.push(w.q(cu + q * t.cos(), co + q * t.sin())) } } }
            hull(&c)
        };
        let (p, whole) = (plan(self.m.pick(16, 8, 4)), plan(16)); // `whole`: the same at every level, for the furniture to keep clear of
        self.hide.push((grow(&p, -0.02), 0.0, z1 - 0.03));
        self.m.prism("Wall", &p, 0.0, z1, Some("Trim"), None);
        let (x, y) = (grow(&p, 0.12), grow(&p, -0.2));
        if self.m.near() { self.m.loft("White", &p, &x, z1 - 0.35, z1 - 0.35) }
        self.m.loft("White", &x, &x, z1 - 0.35, z1 + 0.1);
        self.m.loft("White", &x, &y, z1 + 0.1, z1 + 0.1);
        if self.m.mid() { self.m.loft("White", &y, &y, z1 + 0.1, z1) }
        let y = grow(&p, 0.05);
        for (z0, h, m) in [(0.0, 0.28, "Pave"), (z1 - 1.0, 0.42, "Accent")] {
            if m == "Pave" && !self.m.near() { continue }
            self.m.loft(m, &y, &y, z0, z0 + h);
            if self.m.near() { self.m.loft(m, &y, &p, z0 + h, z0 + h) }
            if z0 > 0.0 && self.m.near() { self.m.loft(m, &p, &y, z0, z0) }
        }
        let m = cnt((wd - 1.2) / 1.7).max(1);
        let od = (face - dp) / 2.0 - if mode != 2 && dp > 3.0 { 1.0 } else { 0.0 };
        for i in 0..m {
            let [x, y] = w.q(u + (i as f64 - (m - 1) as f64 / 2.0) * 1.7, od);
            let e = ((face + dp) / 2.0 - 0.45).min(0.6);
            self.lathe(&["White"], x, y, z1 - 0.02, &[[e + 0.14, 0.0], [e + 0.14, 0.2], [e, 0.24]], 14, false);
            self.lathe(&["Block"], x, y, z1 + 0.2, &[[e, 0.0], [e * 0.6, 0.16]], 14, true);
        }
        let f = ((z1 / FL) as i64).max(1);
        let mut uc = u - side * if mode == 0 { 0.42 } else { wd * 0.24 };
        let room = (wd / 2.0 - 0.85).max(0.0); // door and portholes keep inside the round edges of a slim tower
        uc = cl(uc, u - room, u + room);
        let bw = (wd * 0.42).min(1.9);
        let ub = if mode == 2 { u } else { u + side * wd * 0.17 };
        if mode != 2 { for i in 1..=f { let z = i as f64 * FL + (SILL + HEAD) / 2.0; if z < z1 - 1.6 { self.porthole(w, uc, z, 0.62, "Accent", face) } } }
        if mode != 0 {
            let (z0, zt, ff) = (if mode == 2 { self.gh } else { FL } + 0.45, z1 - 1.35, face + 0.03);
            if zt - z0 > 1.2 {
                self.blockflat(w, ub - bw / 2.0, ub + bw / 2.0, ff, z0, zt, if z1 < 22.0 { 0.55 } else { 0.8 });
                for s in [-1.0, 1.0] { let x = ub + s * bw / 2.0; self.slab(w, "White", x - 0.09, x + 0.09, face, face + 0.14, z0 - 0.1, zt + 0.1, "te") }
                self.slab(w, "White", ub - bw / 2.0 - 0.09, ub + bw / 2.0 + 0.09, face, face + 0.16, zt + 0.02, zt + 0.16, "teu");
                self.slab(w, "White", ub - bw / 2.0 - 0.09, ub + bw / 2.0 + 0.09, face, face + 0.16, z0 - 0.16, z0, "teu");
                for i in 1..=f { let z = i as f64 * FL + HEAD + 0.02; if z0 + 0.5 < z && z < zt - 0.5 { self.slab(w, "White", ub - bw / 2.0, ub + bw / 2.0, face, face + 0.12, z, z + 0.22, "tu") } }
            }
        }
        // the stair's own street door under a half round hood
        if mode == 2 { uc = u } else { self.info.doors.push(w.q(uc, face)) }
        if self.m.l == 2 { return whole }
        self.door(w, uc, face + 0.05, 1.15, 2.3, 2.42, 1);
        let hood: Vec<V3> = (0..=10).map(|i| { let t = PI * i as f64 / 10.0; w.p(uc + 1.15 * t.cos(), face - 0.02 + if mode != 2 { 0.72 } else { 0.6 } * t.sin(), 2.62) }).collect();
        self.plate("White", &hood, [0.0, 0.0, 0.2], "Accent");
        whole
    }
    /// a tall blade: o0 (inside) to o1 (outside), quarter round at the top, swept in at the foot
    #[allow(clippy::too_many_arguments)]
    fn fin(&mut self, w: &Wall, u: f64, th: f64, o0: f64, o1: f64, z0: f64, z1: f64, drop: f64, foot: f64) {
        let (r, n) = (o1 - o0, self.m.pick(10, 5, 3));
        let mut p: Vec<V2> = vec![[o0, z0]];
        if foot > 0.0 { p.extend((0..4).map(|i| { let t = PI / 2.0 * i as f64 / 3.0; [o1 - r * 0.8 * (1.0 - t.sin()), z0 + foot * (1.0 - t.cos())] })) } else { p.push([o1, z0]) }
        let k = (r * 1.1).min(1.9);
        p.extend((0..=n).map(|i| { let t = PI / 2.0 * i as f64 / n as f64; [o1 - r + r * t.cos(), z1 - k + k * t.sin()] }));
        if drop > 0.0 { p.push([o0, z1 - drop]) }
        p.dedup_by(|b, a| hyp(*a, *b) <= 1e-3);
        let q: Vec<V3> = p.iter().map(|q| w.p(u - th / 2.0, q[0], q[1])).collect();
        self.plate("Accent", &q, [w.d[0] * th, w.d[1] * th, 0.0], "Accent")
    }
    /// a fin that runs up the front, folds over the cap in a round shoulder and dies into it at the back
    #[allow(clippy::too_many_arguments)]
    fn foldfin(&mut self, w: &Wall, u: f64, th: f64, face: f64, o1: f64, z0: f64, zt: f64, rise: f64, bk: f64, foot: f64) {
        let r = (rise + 0.4).min(1.3);
        let mut p: Vec<V2> = vec![[face - 0.1, z0]];
        p.extend((0..4).map(|i| { let t = PI / 2.0 * i as f64 / 3.0; [o1 - (o1 - face) * 0.8 * (1.0 - t.sin()), z0 + foot * (1.0 - t.cos())] }));
        let n = self.m.pick(8, 4, 2);
        p.extend((0..=n).map(|i| { let t = PI / 2.0 * i as f64 / n as f64; [o1 - r + r * t.cos(), zt + rise - r + r * t.sin()] }));
        let x0 = o1 - r;
        p.extend((1..=n).map(|i| { let t = i as f64 / n as f64; [x0 + (bk - x0) * t, zt + rise - (rise - 0.05) * smooth(t)] }));
        p.extend([[bk, zt - 0.3], [face - 0.1, zt - 0.3]]);
        let q: Vec<V3> = p.iter().map(|q| w.p(u - th / 2.0, q[0], q[1])).collect();
        self.plate("Accent", &q, [w.d[0] * th, w.d[1] * th, 0.0], "Accent")
    }
    // ------------------------------------------------ deck life
    /// a pool with round ends in a white kerb
    fn pool(&mut self, x: f64, y: f64, z: f64, l: f64, wd: f64, t: f64) {
        self.wet = true;
        let (c, s, r) = (t.cos(), t.sin(), wd / 2.0);
        let sh = |g: f64| -> Vec<V2> {
            let n = self.m.pick(10, 6, 3);
            let e = |k: f64, a0: f64| (0..=n).map(move |i| { let t = a0 + PI * i as f64 / n as f64; [k * (l / 2.0 - r) + (r + g) * t.cos(), (r + g) * t.sin()] });
            e(1.0, -PI / 2.0).chain(e(-1.0, PI / 2.0)).map(|q: V2| [x + q[0] * c - q[1] * s, y + q[0] * s + q[1] * c]).collect()
        };
        let (a, b, d) = (sh(0.55), sh(0.0), sh(0.08));
        if self.m.l == 2 { self.flat("White", &a, z + 0.2); self.flat("Water", &d, z + 0.34); return }
        self.m.loft("White", &a, &a, z, z + 0.34);
        self.m.loft("White", &a, &d, z + 0.34, z + 0.34);
        self.m.loft("White", &d, &b, z + 0.34, z + 0.22);
        self.flat("Water", &d, z + 0.24);
        if self.m.near() { for q in [-0.3, 0.3] { self.m.obox("Metal", [x + c * (l / 2.0 + 0.1) - s * q, y + s * (l / 2.0 + 0.1) + c * q, z + 0.3], [-s, c, 0.0], [-c, -s, 0.0], UP, 0.06, 0.7, 0.75, "") } }
    }
    /// round deck bar under its own small disc
    fn bar(&mut self, x: f64, y: f64, z: f64) {
        let n = 10;
        if self.m.l == 2 { let p = round(x, y, 2.1, 8); self.m.loft("Fabric", &p, &p, z + 2.5, z + 3.0); self.flat("White", &p, z + 3.05); self.disc("Accent", x, y, z + 3.15, 1.65, 8); self.disc("White", x, y, z + 3.25, 1.1, 6); return }
        if self.m.l == 1 { // the counter's edge and the roof
            self.lathe(&["Accent"], x, y, z, &[[1.42, 0.0], [1.42, 1.08]], 8, true);
            self.lathe(&["Fabric", "White", "Accent", "White"], x, y, z + 2.7, &[[2.1, 0.0], [2.1, 0.3], [1.6, 0.42], [1.1, 0.5], [0.5, 0.56]], 12, true);
            return
        }
        self.lathe(&["Accent", "White"], x, y, z, &[[1.25, 0.0], [1.25, 0.95], [1.42, 0.98], [1.42, 1.08], [0.95, 1.08]], n, false);
        self.lathe(&["White"], x, y, z, &[[0.95, 1.08], [0.95, 0.1]], n, false);
        self.disc("Deck", x, y, z + 0.1, 0.96, n);
        self.lathe(&["White"], x, y, z + 0.1, &[[0.3, 0.0], [0.24, 2.3], [0.6, 2.62]], 6, false);
        self.lathe(&["Trim", "White", "Fabric", "White"], x, y, z + 2.7, &[[0.3, 0.0], [2.0, 0.0], [2.1, 0.05], [2.1, 0.3], [1.6, 0.42]], n + 4, false);
        self.lathe(&["Accent", "White"], x, y, z + 3.12, &[[1.6, 0.0], [1.1, 0.08], [0.5, 0.14]], n + 4, true);
        for i in 0..6 { let t = 2.0 * PI * i as f64 / 6.0; self.lathe(&["Fabric"], x + 1.85 * t.cos(), y + 1.85 * t.sin(), z, &[[0.13, 0.0], [0.1, 0.55], [0.2, 0.74]], 5, true) }
    }
    fn dance(&mut self, x: f64, y: f64, z: f64, r: f64) {
        let n = self.m.pick(if self.big { 18 } else { 24 }, 12, 8);
        if self.m.l == 2 { self.disc("Accent", x, y, z + 0.1, r, n); self.disc("White", x, y, z + 0.2, r * 0.75, n); return }
        for (a, b, m) in [(1.0, 0.78, "Accent"), (0.78, 0.70, "White"), (0.70, 0.36, "Trim"), (0.36, 0.28, "White"), (0.28, 0.02, "Accent")] { self.m.loft(m, &round(x, y, r * a, n), &round(x, y, r * b, n), z + 0.09, z + 0.09) }
        let p = round(x, y, r, n);
        self.m.loft("White", &p, &p, z, z + 0.09);
    }
    /// a long white trough of clipped green beside the rail, which lies towards t
    fn planter(&mut self, x: f64, y: f64, z: f64, t: f64) {
        let (c, s) = (t.cos(), t.sin());
        let p = |a: f64, b: f64| -> Vec<V2> { [[-b, -a], [b, -a], [b, a], [-b, a]].iter().map(|q| [x + c * q[0] - s * q[1], y + s * q[0] + c * q[1]]).collect() };
        let (a, b) = (p(1.25, 0.42), p(1.13, 0.3));
        self.m.loft("White", &a, &a, z, z + 0.5);
        if self.m.l < 2 { self.m.loft("White", &a, &b, z + 0.5, z + 0.5) }
        self.clipped(&b, z + 0.48, 0.5);
    }
    /// A garden in the deck: a lawn in a clipped hedge and a white kerb with round ends, palms down the middle of it.
    fn garden(&mut self, x: f64, y: f64, z: f64, hx: f64, hy: f64) {
        let (n, r) = (self.m.pick(if self.big { 4 } else { 6 }, 3, 1), hx.min(hy).min(2.4));
        let p: Vec<V2> = [(1.0, -1.0, -0.5), (1.0, 1.0, 0.0), (-1.0, 1.0, 0.5), (-1.0, -1.0, 1.0)].iter().flat_map(|&(a, b, t0)| (0..=n).map(move |i| { let t = PI * (t0 + 0.5 * i as f64 / n as f64); [x + a * (hx - r) + r * t.cos(), y + b * (hy - r) + r * t.sin()] })).collect();
        // where the ends are full half circles two points fall together
        let p: Vec<V2> = (0..p.len()).filter(|&i| hyp(p[i], p[(i + 1) % p.len()]) > 0.02).map(|i| p[i]).collect();
        let k = grow(&p, -0.3);
        if self.m.l == 2 { self.m.loft("White", &p, &k, z, z + 0.45) }
        else {
            self.m.loft("White", &p, &p, z, z + 0.45);
            self.m.loft("White", &p, &k, z + 0.45, z + 0.45);
        }
        if hx.min(hy) < 1.7 { self.clipped(&k, z + 0.43, 0.42) }
        else {
            let g = grow(&k, -0.55);
            if self.m.l == 2 { self.m.loft("Hedge", &k, &g, z + 0.45, z + 0.95) }
            else {
                self.m.loft("Hedge", &k, &k, z + 0.45, z + 0.95);
                self.m.loft("Hedge", &k, &g, z + 0.95, z + 0.95);
            }
            if self.m.near() { self.m.loft("Hedge", &g, &g, z + 0.95, z + 0.5) }
            self.flat("Lawn", &g, z + self.m.pick(0.5, 0.5, 0.95));
        }
        let (l, along) = (hx.max(hy) - 1.7, hx >= hy);
        let m = if l < 1.2 { 1 } else { cnt(2.0 * l / 5.4).max(1) + 1 };
        for i in 0..m {
            let a = if m == 1 { 0.0 } else { l * (2.0 * i as f64 / (m - 1) as f64 - 1.0) };
            let b = if hx.min(hy) > 2.4 { if i % 2 == 0 { 0.6 } else { -0.6 } } else { 0.0 };
            let (px, py) = if along { (x + a, y + b) } else { (x + b, y + a) };
            self.palm(px, py, z + 0.1, 3.4 + 0.4 * (i % 3) as f64, 1.0);
        }
    }
    /// a round roof light over the ballroom: glass block in a white kerb
    fn dome(&mut self, x: f64, y: f64, z: f64, r: f64) {
        let n = self.m.pick(20, 12, 8);
        self.lathe(&["Accent", "White", "White"], x, y, z, &[[r, 0.0], [r, 0.3], [r, 0.45], [r - 0.22, 0.5]], n, false);
        self.lathe(&["BlockF"], x, y, z, &[[r - 0.22, 0.46], [r * 0.6, 0.78], [r * 0.2, 0.92]], n, true);
        if self.m.near() { for i in 0..8 { let t = PI * i as f64 / 4.0; let (c, s) = (t.cos(), t.sin()); let p = |a: f64, b: f64, h: f64| [x + c * a - s * b, y + s * a + c * b, z + h]; self.m.quad("White", p(r * 0.6, -0.05, 0.82), p(r - 0.22, -0.05, 0.5), p(r - 0.22, 0.05, 0.5), p(r * 0.6, 0.05, 0.82)) } }
    }
    /// What a big deck still has room for: again and again its largest free rectangle becomes a garden along the deck's
    /// own lines, with a walk all round, and the second big one a pool if the ship has none yet.
    /// `twin`: the line about which the deck is symmetrical.
    fn fill(&mut self, dk: &mut Deck, most: usize, twin: Option<f64>) {
        let b = bbox(&dk.p);
        let step = ((b[2] - b[0]).max(b[3] - b[1]) / 60.0).max(0.45);
        let far = |p: &[V2], x: f64, y: f64| (0..p.len()).map(|i| { let (a, b) = (p[i], p[(i + 1) % p.len()]); let (dx, dy) = (b[0] - a[0], b[1] - a[1]); let t = (((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy).max(1e-9)).clamp(0.0, 1.0); hyp([x, y], [a[0] + dx * t, a[1] + dy * t]) }).fold(f64::MAX, f64::min);
        let (mx, my) = (twin.unwrap_or((b[0] + b[2]) / 2.0), (b[1] + b[3]) / 2.0);
        let (nx, ny) = (((b[2] - b[0]) / 2.0 / step) as i64, ((b[3] - b[1]) / 2.0 / step) as i64);
        let (w, h) = ((2 * nx + 1) as usize, (2 * ny + 1) as usize);
        let at_ = |i: usize, j: usize| [mx + (i as i64 - nx) as f64 * step, my + (j as i64 - ny) as f64 * step];
        let mut free: Vec<bool> = (0..w * h).map(|q| {
            let [x, y] = at_(q % w, q / w);
            inside(&dk.p, x, y) && far(&dk.p, x, y) > 1.3 && dk.u.iter().all(|u| !inside(u, x, y) && far(u, x, y) > 0.9) && dk.t.iter().all(|t| hyp([x, y], [t[0], t[1]]) - t[2] > 0.35)
        }).collect();
        if twin.is_some() { for j in 0..h { for i in 0..w / 2 { let (a, b) = (j * w + i, j * w + w - 1 - i); let f = free[a] && free[b]; free[a] = f; free[b] = f } } }
        for _ in 0..most {
            // the largest free rectangle: for every row the free height above it, for every start the widest run
            let (mut up, mut best) = (vec![0usize; w], (0.0, 0, 0, 0, 0));
            for j in 0..h {
                for i in 0..w { up[i] = if free[j * w + i] { up[i] + 1 } else { 0 } }
                for i in 0..w {
                    let mut low = usize::MAX;
                    for e in i..w {
                        low = low.min(up[e]);
                        if low == 0 { break }
                        let (lx, ly) = ((e - i) as f64 * step, (low - 1) as f64 * step);
                        let v = lx.min(ly).min(9.0) * lx.max(ly);
                        if lx.min(ly) >= 2.2 && lx.max(ly) >= 3.0 && v > best.0 + 1e-6 { best = (v, i, e, j + 1 - low, j) }
                    }
                }
            }
            let (v, i0, i1, j0, j1) = best;
            if v == 0.0 { return }
            let (p, q) = (at_(i0, j0), at_(i1, j1));
            let (c, mut hx, mut hy) = ([(p[0] + q[0]) / 2.0, (p[1] + q[1]) / 2.0], (q[0] - p[0]) / 2.0, (q[1] - p[1]) / 2.0);
            let along = hx >= hy;
            if along { hy = hy.min(4.8) } else { hx = hx.min(4.8) }
            let wet = !self.wet && hx.max(hy) > 5.0 && hx.min(hy) > 2.5 && (twin.is_none() || (c[0] - mx).abs() < 0.1);
            let k = if wet { 1 } else { ((2.0 * hx.max(hy)) / 24.0).ceil().max(1.0) as usize };
            let l = (2.0 * hx.max(hy) - 2.4 * (k - 1) as f64) / k as f64;
            let pair = twin.is_some_and(|m| (c[0] - m).abs() > 0.1);
            for x in [c[0], 2.0 * mx - c[0]].into_iter().take(1 + pair as usize) {
                dk.u.push(rect(x - hx - 0.2, c[1] - hy - 0.2, x + hx + 0.2, c[1] + hy + 0.2));
                if wet { self.pool(x, c[1], dk.z, (hx.max(hy) * 2.0 - 1.2).min(12.0), (hx.min(hy) * 2.0 - 1.2).min(4.6), if along { 0.0 } else { PI / 2.0 }); continue }
                for i in 0..k {
                    let a = (i as f64 - (k - 1) as f64 / 2.0) * (l + 2.4);
                    if along { self.garden(x + a, c[1], dk.z, l / 2.0, hy) } else { self.garden(x, c[1] + a, dk.z, hx, l / 2.0) }
                }
                for j in 0..h { for i in 0..w { let [gx, gy] = at_(i, j); if (gx - x).abs() < hx + 2.2 && (gy - c[1]).abs() < hy + 2.2 { free[j * w + i] = false } } }
            }
            if wet { for j in 0..h { for i in 0..w { let [gx, gy] = at_(i, j); if (gx - c[0]).abs() < hx + 2.2 && (gy - c[1]).abs() < hy + 2.2 { free[j * w + i] = false } } } }
        }
    }
    /// deck tennis court: painted field, white lines, a low net
    fn court(&mut self, x: f64, y: f64, z: f64, l: f64, wd: f64, t: f64) {
        let (c, s) = (t.cos(), t.sin());
        let p = |a: f64, b: f64, h: f64| [x + c * a - s * b, y + s * a + c * b, z + h];
        let q = |g: &mut Self, m: &str, a0: f64, b0: f64, a1: f64, b1: f64, h: f64| g.m.quad(m, p(a0, b0, h), p(a1, b0, h), p(a1, b1, h), p(a0, b1, h));
        let (a, b, w) = (l / 2.0, wd / 2.0, 0.06);
        q(self, "Strip", -a, -b, a, b, 0.09);
        if self.m.l == 2 { return }
        for e in [-1.0, 1.0] {
            q(self, "White", -a + 0.3, e * (b - 0.36) - w, a - 0.3, e * (b - 0.36) + w, 0.14);
            q(self, "White", e * (a - 0.36) - w, -b + 0.42, e * (a - 0.36) + w, b - 0.42, 0.14);
            q(self, "White", e * a * 0.42 - w, -b + 0.42, e * a * 0.42 + w, b - 0.42, 0.14);
            let o = p(0.0, e * b, 0.0);
            self.lathe(&["White"], o[0], o[1], z, &[[0.07, 0.0], [0.07, 1.2]], 6, true);
        }
        q(self, "White", -a * 0.42 + 0.06, -w, a * 0.42 - 0.06, w, 0.14);
        self.both("White", &[p(0.0, -b, 1.1), p(0.0, b, 1.1), p(0.0, b, 1.0), p(0.0, -b, 1.0)], 0.03);
        if self.m.l > 0 { return }
        self.both("Trim", &[p(0.0, -b, 0.99), p(0.0, b, 0.99), p(0.0, b, 0.35), p(0.0, -b, 0.35)], 0.02);
    }
    /// furniture round a deck, just inside its rail: L lounger, P parasol, B palm, T table
    fn furnish(&mut self, dk: &mut Deck, rg: &Ring, off: f64, pattern: &str, cap: usize) {
        let (pat, rg) = (pattern.as_bytes(), rg.f());
        let sp = if cap < 99 { 0.0 } else { rg.len / if self.vol < 20000.0 { 36.0 } else { 28.0 } }; // on a very long deck the furniture spreads out
        let (mut k, mut go, mut i, mut u) = (0usize, 0.0, 0usize, 0.0);
        for (p, q, l) in &rg.seg {
            while u < *l {
                if k >= cap { return }
                let f = u / l;
                let n = n2(p[2] + (q[2] - p[2]) * f, p[3] + (q[3] - p[3]) * f);
                let (x, y, t) = (p[0] + (q[0] - p[0]) * f + n[0] * off, p[1] + (q[1] - p[1]) * f + n[1] * off, n[1].atan2(n[0]));
                u += 0.45;
                let here = i as f64 * 0.45;
                i += 1;
                if here < go { continue }
                let z = dk.z;
                let put = match pat[k % pat.len()] {
                    b'L' => { let r = dk.put(x, y, 0.88); if r { self.lounger(x, y, z, t + PI) } r }
                    b'P' => { let r = dk.put(x, y, 0.95); if r { self.parasol(x, y, z, 1.3, 2.5, "Fabric") } r }
                    b'H' => { let r = dk.ok(x - t.sin() * 0.8, y + t.cos() * 0.8, 0.8) && dk.ok(x + t.sin() * 0.8, y - t.cos() * 0.8, 0.8) && dk.put(x, y, 1.0); if r { self.planter(x + n[0] * 0.45, y + n[1] * 0.45, z, t) } r }
                    b'B' => { let r = dk.put(x, y, 0.75); if r { self.palm(x, y, z, 2.9, 0.8) } r }
                    _ => { let r = dk.put(x, y, 1.25); if r { self.table(x, y, z, 3, t); self.parasol(x, y, z, 1.35, 2.55, "Fabric") } r }
                };
                if put { k += 1; go = here + if k % 3 == 0 && sp > 2.2 { sp } else { 0.0 } * 2.0 }
            }
            u -= l;
        }
    }
    /// funnel, with two ventilators before it
    fn topdeck(&mut self, z: f64, x: f64, y: f64, aft: f64, k: f64, cowls: bool) {
        let (c, s) = (aft.cos(), aft.sin());
        self.funnel(x, y, z, aft, k);
        if cowls { for b in [-1.35, 1.35] { let a = -4.0; self.cowl(x + c * a * k - s * b * k, y + s * a * k + c * b * k, z, aft + PI, k * 0.95) } }
    }
    /// A big top deck: a glazed lounge with its own small deck between two funnels, marked courts beside it.
    /// `at`: from (along the ship, across it) to the plan; `aft`: the funnels' rake; `reach`: half a funnel's house along the ship.
    #[allow(clippy::too_many_arguments)]
    fn lounge(&mut self, dk: &mut Deck, at: &dyn Fn(f64, f64) -> V2, l: f64, wd: f64, n: i64, ax: usize, aft: f64, reach: f64, sides: &[f64]) {
        let z = dk.z;
        let (wl, lw) = (cl(l * 0.36, 8.0, 18.0), (wd * 0.4).min(15.0));
        let kf = ((l / 2.0 - wl / 2.0 - 1.4) / (2.0 * reach)).clamp(0.6, 1.4);
        let (a, kp) = (wl / 2.0 + 0.9 + reach * kf, self.keep);
        let (p, q) = (at(-wl / 2.0, -lw / 2.0), at(wl / 2.0, lw / 2.0));
        let lg = self.ring(&rect(p[0].min(q[0]), p[1].min(q[1]), p[0].max(q[0]), p[1].max(q[1])), &[2.3; 4], RingOpt { pitch: &[3.1], big: &[0, 1, 2, 3], ..Default::default() });
        let zl = self.bridge(&lg, n, n + 1, ax, true);
        self.keep = kp;
        dk.u.push(lg.f().poly(1.3));
        let mut dl = Deck::new(&lg, zl, vec![]);
        let o = at(0.0, 0.0);
        if dl.put(o[0], o[1], 1.5) { self.dome(o[0], o[1], zl, 1.3) }
        self.furnish(&mut dl, &lg, -1.5, "LLP", if lw > 10.0 { 18 } else { 9 });
        if lw > 10.0 { self.fill(&mut dl, 2, None) }
        for e in [a, -a] { let q = at(e, 0.0); self.topdeck(z, q[0], q[1], aft, kf, false); dk.t.push([q[0] + aft.cos() * 0.5 * kf, q[1] + aft.sin() * 0.5 * kf, 3.8 * kf]) }
        let cw = (wd / 2.0 - lw / 2.0 - 2.6).min(5.6);
        if cw > 3.3 { for s in sides {
            let (cb, cl) = (s * (lw / 2.0 + 1.5 + cw / 2.0), (l - 9.0).min(12.5));
            let (q, u) = (at(0.0, cb), at(1.0, cb));
            self.court(q[0], q[1], z, cl, cw, (u[1] - q[1]).atan2(u[0] - q[0]));
            for e in -4..5 { let q = at(e as f64 * cl / 8.6, cb); dk.t.push([q[0], q[1], cw / 2.0 + 0.1]) }
        } }
    }
    /// throw away every face that lies wholly inside a finished volume
    fn hidden(&mut self) {
        let vo: Vec<([f64; 4], &Vec<V2>, f64, f64)> = self.hide.iter().map(|(q, a, b)| (bbox(q), q, *a, *b)).collect();
        let m = &mut *self.m;
        let (polys, pts, uv) = (std::mem::take(&mut m.polys), std::mem::take(&mut m.pts), std::mem::take(&mut m.uv));
        for mut p in polys {
            let r = p.first as usize..(p.first + p.n) as usize;
            let q = &pts[r.clone()];
            let mut b = [f64::MAX, f64::MAX, f64::MAX, f64::MIN, f64::MIN, f64::MIN];
            for v in q { for k in 0..3 { b[k] = b[k].min(v[k]); b[k + 3] = b[k + 3].max(v[k]) } }
            if vo.iter().any(|(c, o, z0, z1)| b[0] > c[0] && b[1] > c[1] && b[3] < c[2] && b[4] < c[3] && b[2] >= *z0 && b[5] <= *z1 && q.iter().all(|v| inside(o, v[0], v[1]))) { continue }
            p.first = m.pts.len() as u32;
            m.pts.extend_from_slice(q);
            m.uv.extend_from_slice(&uv[r]);
            m.polys.push(p);
        }
    }
}
/// bays into shops of one, two and three bays
fn units(mut n: i64, k: usize) -> Vec<i64> {
    let t = |n: i64| -> Vec<i64> { match n { 1 => vec![1], 2 => vec![2], 3 => vec![2, 1], 4 => vec![1, 2, 1], 5 => vec![2, 1, 2], 6 => vec![1, 3, 2], 7 => vec![2, 3, 2], _ => vec![] } };
    if n <= 7 { let mut o = t(n); if k % 2 == 1 { o.reverse() } return o }
    let mut o = vec![];
    while n > 4 { let x = [2, 1, 3, 2, 1, 2, 3][(o.len() + k) % 7]; o.push(x); n -= x }
    o.extend(t(n));
    o
}
fn roundslab(n: usize, w: &Wall, u0: f64, u1: f64, o0: f64, o1: f64, r: f64) -> Vec<V2> {
    let r = r.min((u1 - u0) / 2.0 - 0.02).min((o1 - o0) / 2.0 - 0.02);
    let mut p = vec![];
    for cu in [u0 + r, u1 - r] { for co in [o0 + r, o1 - r] { for i in 0..n { let t = 2.0 * PI * (i as f64 + 0.5) / n as f64; p.push(w.q(cu + r * t.cos(), co + r * t.sin())) } } }
    hull(&p)
}
/// where the main door is: its ring and corner
struct Way { v: Wall }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (wd, dp, n, shape, ground) = (lot.w, lot.d, lot.floors.max(1) as i64, lot.shape, lot.ground);
    m.soft.extend(["Leaf", "Fun", "FunW", "FunD", "WallR", "AccentR", "WhiteR"].map(String::from));
    let vol = wd * dp * n as f64;
    // the street level gets the plot's edges first: a terrace or a deep canopy sets the house back
    let (x0, x1, mut y0, y1) = (-wd / 2.0 + 0.65, wd / 2.0 - 0.75, -dp / 2.0 + 0.75, dp / 2.0 - 0.65);
    let deep = (y1 - y0) * 0.34; // on a shallow lot the house keeps its two thirds
    if ground == 3 { y0 += deep.min(3.5) } else if ground == 1 && shape == 3 { y0 += (deep * 0.5).min(1.6) }
    let (bw, bd) = (x1 - x0, y1 - y0);
    let mn = bw.min(bd);
    let mut s = Site {
        n, x0, x1, y0, y1, bw, bd, mn, dp,
        r1: cl(0.27 * mn, 3.6, 6.0).min(mn * 0.45), rr: cl(0.21 * mn, 2.1, 3.6).min(mn * 0.27), ins: if mn > 14.0 { 1.15 } else { 0.7 },
        ax: (bd >= bw) as usize, wd, ground,
    };
    let mut g = G {
        m, r: Rand::new(4), w: wd, d: dp, h: n as f64 * FL, vol, ground, gh: 3.4,
        mul: if vol < 9000.0 { if shape == 2 { 1.25 } else { 1.05 } } else if vol < 20000.0 { 1.5 } else { 2.1 },
        fine: if vol < 14000.0 { 1.0 } else if vol < 26000.0 { 0.8 } else { 0.7 } * if shape == 2 { 0.9 } else { 1.0 }, big: vol > 14000.0, wet: false, keep: 0.0, hide: vec![], info: Info { pave: 0.045, ..Info::default() }, cloth: vec![], core: vec![],
    };
    let way = match shape { 1 => g.liner(&mut s), 2 => g.corner(&mut s), _ => g.twins(&mut s) };
    g.pavement(&s, way);
    g.hidden();
    for (p, a, b) in std::mem::take(&mut g.core) { g.m.prism("Strip", &p, a, b, None, None) }
    Info { area: g.keep, ..g.info }
}
/// The plot: the body's edges, its corner radii, how far each deck steps in, and which way the ship points
/// (ax 1: along y, the longer side).
struct Site { n: i64, x0: f64, x1: f64, y0: f64, y1: f64, bw: f64, bd: f64, mn: f64, dp: f64, r1: f64, rr: f64, ins: f64, ax: usize, wd: f64, ground: u8 }

impl G<'_> {
    // ================================================ SHAPE 1: the liner
    fn liner(&mut self, s: &mut Site) -> Option<Way> {
        let (n_, ax) = (s.n, s.ax == 1);
        let mut st: i64 = if n_ == 1 { 0 } else if n_ >= 6 { 3 } else if n_ >= 4 { 2 } else { 1 };
        let h = if n_ >= 6 { cnt(n_ as f64 / 7.0).max(1) } else { 1 };
        let low = if n_ > 1 { n_ - st * h } else { 1 };
        self.gh = if low > 1 { 3.4 } else { 3.0 };
        if s.mn < 9.0 && st == 3 { st = 2 }
        let l = if ax { s.bd } else { s.bw };
        let long = l > 40.0;
        if st > 0 { s.rr = s.rr.max(1.05 + st as f64 * 0.7).min((s.mn - 0.7) / 2.0); s.ins = s.ins.min((s.rr - 1.02) / st as f64) }
        s.r1 = s.r1.min(s.mn - s.rr - 0.7);
        let (r1, rr, ins) = (s.r1, s.rr, s.ins);
        let n = cnt((l - r1 - rr) / 3.8).max(2);
        let p = (l - r1 - rr) / n as f64;
        // how many bays the stern steps back, deck by deck
        let mut k: Vec<i64> = (0..=st).map(|i| if i == 0 { 0 } else { cnt(n as f64 * 0.17 * i as f64).max(i) }).collect();
        for i in 0..=st { let q = &mut k[i as usize]; *q = if i == st { (*q).min(n - 1) } else { (*q).min((n - 1 - (st - i)).max(0)) } }
        let sti = st as usize;
        if st > 1 && k[sti] <= k[sti - 1] { k[sti] = (n - 1).min(k[sti - 1] + 1) }
        // the other end steps too: a little on ordinary lots, as a second flight of terraces on long ones
        let mut e = vec![0i64; sti + 1];
        if st > 0 { e[sti] = if n - k[sti] >= 5 { 2 } else { 0 } }
        if long && st > 0 { e = (0..=st).map(|i| if i == 0 { 0 } else { cnt(n as f64 * 0.1 * i as f64).max(i) }).collect() }
        let f: Vec<i64> = if st > 0 { std::iter::once(0).chain((0..=st).map(|i| n_ - (st - i) * h)).collect() } else { vec![0, 1] };
        let rings: Vec<Ring> = (0..=sti).map(|i| {
            let (g, a, b) = (i as f64 * ins, k[i] as f64 * p, e[i] as f64 * p);
            let q = if ax { rect(s.x0 + g, s.y0 + g + a, s.x1 - g, s.y1 - g - b) } else { rect(s.x0 + g + b, s.y0 + g, s.x1 - g - a, s.y1 - g) };
            let r = rr - g;
            let t = if ax { [3.8, p, 3.8, p] } else { [p, 3.8, p, 3.8] };
            self.ring(&q, &[r, r1 - g, r, r], RingOpt { pitch: &t, big: &[1], ..Default::default() })
        }).collect();
        let (wf, wk) = if ax { (1, 3) } else { (0, 2) };
        let (w, wb) = (rings[0].walls[wf]?, rings[0].walls[wk]?);
        let tb = if long && n - k[sti] - e[sti] > 3 { 2 } else { 1 };
        let j = k[sti].min(n - tb);
        let u = { let u = (j as f64 + tb as f64 / 2.0) * p; if ax { u } else { w.l - u } };
        let sd = if ax { -1.0 } else { 1.0 };
        let zt = n_ as f64 * FL + 2.3 + if long { FL } else { 0.0 };
        let bi = |j: i64| if ax { n - 1 - j } else { j };
        let js = (k[sti] + (n > 2) as i64).min(n - 1 - e[sti]);
        let ub = (bi(js) as f64 + 0.5) * p;
        let top;
        if st > 0 {
            for i in 0..sti { self.tier(&rings[i], f[i], f[i + 1], true, s.ax, &[], None, None) }
            top = self.bridge(&rings[sti], f[sti], n_, s.ax, true);
        } else { self.tier(&rings[0], 0, 1, true, s.ax, &[], None, None); top = FL }
        let mut skip: Vec<(usize, i64)> = (0..tb).map(|q| (wf, if ax { j + q } else { w.n - 1 - j - q })).collect();
        skip.push((wk, bi(js)));
        self.floor0(&rings[0], &[0, 1], &[1], None, &skip, true);
        let dpt = 3.0 + ins * (st - 1).max(0) as f64;
        let twr = self.stairtower(&w, u, tb as f64 * p, dpt, zt, 0.62, sd, (tb > 1) as u8);
        self.fin(&w, u + sd * (tb as f64 * p / 2.0 - 0.02), if tb > 1 { 0.66 } else { 0.46 }, -1.3, 1.15, FL + 1.15, zt + 3.0, 2.95, 0.9);
        let q = w.q(u - sd * 0.5, -1.5);
        self.flagmast(q[0], q[1], zt, 5.2);
        let tbk = self.stairtower(&wb, ub, p, 1.9 + ins * st as f64, n_ as f64 * FL + if st > 0 { 1.0 } else { 2.6 }, 0.4, 1.0, 2);
        let jb: Vec<i64> = if long { vec![js + 2, js + 4, js + 6] } else { vec![if js + 2 < n { js + 2 } else { js - 2 }] };
        for jb in jb { if (0..n).contains(&jb) { for q in 1..f[1] { self.balcony(&wb, (bi(jb) as f64 + 0.5) * p, q as f64 * FL) } } }
        // the decks
        let aft = if ax { PI / 2.0 } else { PI };
        let b = bbox(&rings[sti].poly(0.0));
        let (cx, cy, bx, by) = ((b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0, b[2] - b[0], b[3] - b[1]);
        let (lb, wb_) = if ax { (by, bx) } else { (bx, by) };
        let at_ = |a: f64, b: f64| if ax { [cx + b, cy + a] } else { [cx - a, cy + b] };
        let tt = vec![grow(&twr, 0.4), grow(&tbk, 0.4)];
        let mut d3 = Deck::new(&rings[sti], top, tt.clone());
        let (lounge, two, cs) = (lb > 25.0 && wb_ > 14.0, lb > 17.0, if ax { -1.0 } else { 1.0 });
        if lounge {
            self.lounge(&mut d3, &at_, lb, wb_, n_, s.ax, aft, 3.41, &[cs]);
            for e in [9.0, -9.0, 6.0, 12.0] { let q = at_(e, -cs * ((wb_ * 0.4).min(15.0) / 2.0 + 3.3)); if d3.put(q[0], q[1], 2.4) { self.bar(q[0], q[1], top); break } }
        } else {
            // two funnels in line where the deck is long, side by side where it is broad and short
            let line = two && st > 0;
            let broad = if !line && wb_ > 30.0 { vec![-0.22 * wb_, 0.22 * wb_] } else { vec![0.0] };
            let mut kf = cl(s.mn / 21.0, 0.62, 1.4);
            if line { kf = kf.min((lb * 0.416 - 0.8) / 6.82) }
            kf = kf.min((lb - 1.6) / 6.82).max(0.55);
            let q = if st > 0 { lb * if lb < 14.0 { 0.12 } else { 0.16 } } else { lb * 0.22 };
            for b in broad {
                let o = at_(q, b);
                self.topdeck(top, o[0], o[1], aft, kf, true);
                d3.t.push([o[0], o[1], 3.7 * kf]);
                for a in [-1.4, 1.4] { let o = at_(q - 4.0 * kf, b + a); d3.t.push([o[0], o[1], 0.8]) }
            }
            if line {
                let o = at_(-q * 1.6, 0.0);
                self.topdeck(top, o[0], o[1], aft, kf, false);
                d3.t.push([o[0], o[1], 3.7 * kf]);
                for e in [0.36, 0.3, -0.38, 0.42] { let q = at_(-e * lb, 0.0); if d3.put(q[0], q[1], 2.6) { self.bar(q[0], q[1], top); break } }
            }
            if st == 0 && lb > 15.0 {
                let wd = (wb_ - 4.4).min(3.2);
                let (a, l) = (-lb * 0.27, cl(wb_ * 0.45, wd + 0.6, 10.0));
                let o = at_(a, 0.0);
                self.pool(o[0], o[1], top, l, wd, if ax { 0.0 } else { PI / 2.0 });
                for e in [-1.0, 0.0, 1.0] { let o = at_(a, e * l * 0.36); d3.t.push([o[0], o[1], wd / 2.0 + 0.75]) }
            }
        }
        for i in 0..sti {
            let (p0, p1) = (bbox(&rings[i].poly(0.0)), bbox(&rings[i + 1].poly(0.0)));
            let z = f[i + 1] as f64 * FL;
            let mut u = vec![rings[i + 1].f().poly(0.75)];
            u.extend(tt.iter().cloned());
            let mut dk = Deck::new(&rings[i], z, u);
            let gap = if ax { p1[1] - p0[1] } else { p0[2] - p1[2] };
            let mid = if ax { [(p0[0] + p0[2]) / 2.0 - 0.6, p0[1] + gap / 2.0] } else { [p0[2] - gap / 2.0, (p0[1] + p0[3]) / 2.0 + 0.6] };
            let across = if ax { p0[2] - p0[0] } else { p0[3] - p0[1] };
            if i == 0 && gap > 4.0 {
                let wd = (gap - 2.4).min(3.0);
                let (l, t) = (cl(across * 0.42, 4.2, 10.0), if ax { 0.0 } else { PI / 2.0 });
                self.pool(mid[0], mid[1], z, l, wd, t);
                for e in [-1.0, 0.0, 1.0] { dk.t.push([mid[0] + t.cos() * e * l * 0.36, mid[1] + t.sin() * e * l * 0.36, wd / 2.0 + 0.75]) }
            } else if i == 1 && gap > 4.0 {
                let r = (gap / 2.0 - 0.9).min(2.0);
                self.dance(mid[0], mid[1], z, r);
                dk.t.push([mid[0], mid[1], r + 0.2]);
            }
            self.furnish(&mut dk, &rings[i], -1.75, if i != 1 { "HLLPHLLB" } else { "HTBT" }, 99);
            self.fill(&mut dk, 6, None);
            if i + 1 < sti {
                let q = &rings[i + 1];
                self.deckdoor(&q.arcwall(1, 0.5), 0.0, z, 1.7);
                for (i, yes) in [(if ax { 0 } else { 1 }, true), (if ax { 2 } else { 3 }, long)] {
                    if let Some(w) = q.walls[i].filter(|w| yes && w.l > 3.0) { self.deckdoor(&w, w.b * ((w.n / 2) as f64 + 0.5), z, 1.7) }
                }
            }
        }
        self.furnish(&mut d3, &rings[sti], -1.5, "HLLPLL", 99);
        if two { self.furnish(&mut d3, &rings[sti], -4.4, "TBT", 10) }
        self.fill(&mut d3, 8, None);
        Some(Way { v: rings[0].arcwall(1, 0.5) })
    }
    // ================================================ SHAPE 2: the corner tower
    fn corner(&mut self, s: &mut Site) -> Option<Way> {
        let (n_, ax, x0, y1, mn) = (s.n, s.ax == 1, s.x0, s.y1, s.mn);
        let lt = if n_ <= 2 { n_ } else if n_ < 10 { n_ - 1 } else if n_ < 13 { n_ - 2 } else { n_ - 3 };
        let h = cnt(lt as f64 / 6.0).max(1); // floors of one step
        let mut ct = (lt - 2 * h).max(1);
        let lea = (lt - h).max(1);
        let leb = if lt >= 4 { (lt - 2 * h).max(1) } else { lea };
        self.gh = if ct > 1 { 3.4 } else { 3.0 };
        let gh = self.gh;
        let sq2 = 0.62;
        let rd = cl(0.255 * mn, (0.37 * mn).min(3.5), 6.2);
        let c = [s.x1 - rd, s.y0 + rd];
        let (xe, ys) = (s.x1 - sq2, s.y0 + sq2);
        let dw = cl(0.46 * mn, 2.0 * rd - 1.0, 13.0);
        let up = n_ >= 3;
        let dn = n_.max(lt + 1);
        let rj = rd - sq2 + (rd * rd - (rd - sq2) * (rd - sq2)).sqrt(); // the wings' walls start exactly where they leave the drum
        let mut ra = s.rr.min((dw - 2.4) / 2.0).max(1.7);
        let ell = xe - dw - x0 - ra > 4.6 && y1 - ra - ys - dw > 4.6;
        if !ell { ra = s.rr.min(xe - x0 - rj - 0.7).min(y1 - ys - rj - 0.7).max(0.8); ct = 0 }
        let (l0, l1) = (xe - rj - x0 - ra, y1 - ra - ys - rj);
        let (n0, n1) = (cnt(l0 / 3.8).max(1), cnt(l1 / 3.8).max(1));
        let (b0, b1) = (l0 / n0 as f64, l1 / n1 as f64);
        let drop = |n: i64| if n < 2 || lt < 2 { 0 } else if n < 4 { 1 } else { 2 };
        let (mut ja, mut jb) = (drop(n0), drop(n1));
        let mut lo = vec![(A(1), INF)];
        let (xa, yb, rg);
        let mut so = [(0, n0 - ja - 1), (1, 0)];
        if ell { // two wings round a pool court; the ends of the wings step down
            while ja > 0 && x0 + ja as f64 * b0 + ra > xe - dw - 1.9 { ja -= 1 }
            while jb > 0 && y1 - jb as f64 * b1 - ra < ys + dw + 1.9 { jb -= 1 }
            xa = x0 + ja as f64 * b0;
            yb = y1 - jb as f64 * b1;
            so[0] = (0, n0 - ja - 1);
            lo.extend([(A(4), ct), (W(3), ct), (W(4), ct)]);
            if ja > 0 { lo.extend([(A(0), lea), (A(5), lea), (W(5), lea)]) }
            if jb > 0 { lo.extend([(A(2), leb), (A(3), leb), (W(2), leb)]) }
            rg = self.ring(&[[xa, ys], [xe, ys], [xe, yb], [xe - dw, yb], [xe - dw, ys + dw], [xa, ys + dw]], &[ra, rj, ra, ra, 1.3, ra], RingOpt { pitch: &[b0, b1, 3.8], big: &[1], lo, ..Default::default() });
        } else {
            if ax { ja = 0 } else { jb = 0 }
            xa = x0 + ja as f64 * b0;
            yb = y1 - jb as f64 * b1;
            if ja > 0 { lo.extend([(A(0), lea), (A(3), lea), (W(3), lea)]) }
            if jb > 0 { lo.extend([(A(2), leb), (A(3), leb), (W(2), leb)]) }
            rg = self.ring(&rect(xa, ys, xe, yb), &[ra, rj, ra, ra], RingOpt { pitch: &[b0, b1, 3.8], big: &[1], lo, ..Default::default() });
        }
        self.tier(&rg, 0, lt, true, s.ax, if (n0 - ja).min(n1 - jb) > 1 { &so } else { &[] }, None, None);
        let mut dk = Deck::new(&rg, lt as f64 * FL, vec![round(c[0], c[1], rd + 0.9, 16)]);
        self.floor0(&rg, &[0, 1], &[], None, &[], true);
        let (yn, xw) = if ell { (ys + dw, xe - dw) } else { (y1, x0) };
        // the stepped ends: ring, floors, its street wall, plan area, its end wall
        let mut ends: Vec<(Ring, i64, usize, f64, usize)> = vec![];
        if ja > 0 { ends.push((self.ring(&rect(x0, ys, xa + ra + 0.01, yn), &[ra, 0.01, 0.01, ra], RingOpt { pitch: &[b0, 3.8, b0, 3.8], lo: vec![(A(1), INF), (A(2), INF), (W(1), INF), (W(2), ct)], ..Default::default() }), lea, 0, ja as f64 * b0 * (yn - ys), 3)) }
        if jb > 0 { ends.push((self.ring(&rect(xw, yb - ra - 0.01, xe, y1), &[0.01, 0.01, ra, ra], RingOpt { pitch: &[3.8, b1, 3.8, b1], lo: vec![(A(0), INF), (A(1), INF), (W(0), INF), (W(3), ct)], ..Default::default() }), leb, 1, jb as f64 * b1 * (xe - xw), 2)) }
        // the drum
        let sq = |r: f64| rect(c[0] - r, c[1] - r, c[0] + r, c[1] + r);
        let all = RingOpt { big: &[0, 1, 2, 3], ..Default::default() };
        let dr = self.ring(&sq(rd), &[rd; 4], all);
        let kp = self.keep;
        self.tier(&dr, 0, dn, !up, s.ax, &[], None, None);
        self.keep = kp + area(&dr.f().poly(0.0)) * (n_ - lt).max(0) as f64;
        let (rb, mut top, kp) = (rd - 0.95, dn as f64 * FL, self.keep);
        if up {
            self.planks(&dr.poly(-0.26), top, s.ax, 1.05);
            self.rail(&dr, -0.09, top + 0.67, top + 1.22, &|_| true);
            let b = self.ring(&sq(rb), &[rb; 4], RingOpt { big: &[0, 1, 2, 3], ..Default::default() });
            top = self.bridge(&b, dn, dn + 1, 1, false);
            self.keep = kp;
        }
        self.floor0(&dr, &[], &[1], None, &[], true);
        // crown: a railed disc with a ring of round skylights, two smaller drums under thin discs, then the mast
        let mut z = top;
        let spoke = |g: &mut Self, t: f64, r0: f64, r1: f64, z: f64, w: f64, h: f64| { let (cs, sn) = (t.cos(), t.sin()); g.m.obox("White", [c[0] + cs * (r0 + r1) / 2.0, c[1] + sn * (r0 + r1) / 2.0, z], [-sn, cs, 0.0], [-cs, -sn, 0.0], UP, w, r1 - r0, h, "b") };
        if up {
            let rr = rb + 0.62;
            self.roundrail(c[0], c[1], z + 0.05, rr, 0.9);
            let rs = rb * 0.56 + 0.18;
            let rq = (rs + rr) / 2.0 + 0.1;
            for i in 0..12 {
                let t = 2.0 * PI * (i as f64 + 0.5) / 12.0;
                let e = ((rr - rs) * 0.3).min(0.42);
                let (x, y) = (c[0] + t.cos() * rq, c[1] + t.sin() * rq);
                self.lathe(&["Metal"], x, y, z, &[[e + 0.08, 0.0], [e + 0.08, 0.12], [e, 0.14]], 8, false);
                self.disc("Block", x, y, z + 0.13, e, self.m.pick(8, 8, 4));
                spoke(self, 2.0 * PI * i as f64 / 12.0, rs + 0.1, rr - 0.1, z - 0.02, 0.1, 0.1);
            }
        }
        for (a, hh) in [(0.56, 1.5), (0.30, 1.2)] {
            let (r, o) = (rd * a, rd * a + 0.8);
            self.lathe(&["Wall"], c[0], c[1], z, &[[r, 0.0], [r, hh]], 24, false);
            self.lathe(&["Accent"], c[0], c[1], z + hh * 0.4, &[[r + 0.05, 0.0], [r + 0.05, 0.45]], 24, false);
            self.lathe(&["White", "White", "Accent", "White", "Trim"], c[0], c[1], z + hh, &[[r, 0.0], [o - 0.08, 0.0], [o, 0.08], [o, 0.3], [o - 0.12, 0.36], [0.1, 0.42]], 24, true);
            z += hh + 0.4;
            let ri = if a > 0.5 { rd * 0.3 + 0.06 } else { 0.3 };
            for i in 0..12 { spoke(self, 2.0 * PI * i as f64 / 12.0, ri, o - 0.2, z - 0.03, 0.09, 0.07) }
        }
        self.flagmast(c[0], c[1], z, if n_ > 2 { 6.0 + n_ as f64 * 0.12 } else { 4.4 });
        let v = dr.arcwall(1, 0.5);
        self.fin(&v, 0.0, 0.66, -1.5, 0.72, gh + 0.4, top + 1.7, 1.6, 0.0);
        self.fin(&v, 0.0, 0.3, -1.5, 1.22, gh + 0.4, top + 2.7, 2.6, 0.0);
        // the stepped ends, each with its own deck
        for (e, le, street, ar, nw) in &ends {
            self.tier(e, 0, *le, true, s.ax, &[], Some(ar * *le as f64), None);
            self.floor0(e, &[*street], &[], None, &[], !ell);
            let mut d = Deck::new(e, *le as f64 * FL, vec![rg.f().poly(0.75)]);
            self.furnish(&mut d, e, -1.75, "HLPLBH", 6);
            self.fill(&mut d, 3, None);
            if let Some(q) = e.walls[*nw].filter(|q| q.l > 2.3 && *le > 1) { for f in 1..*le { self.balcony(&q, q.l / 2.0, f as f64 * FL) } }
            let i = if *nw == 2 { 2 } else if ell { 5 } else { 3 };
            if let Some(q) = rg.walls[i].filter(|q| q.l > 1.9) { self.deckdoor(&q, q.l / 2.0, *le as f64 * FL, 1.7) }
        }
        let mut kf = cl(mn / 26.0, 0.55, 1.0);
        let (fx, fy);
        if ell {
            let (a0, a1, cz) = (x0 + ra, y1 - ra, ct as f64 * FL);
            let r = s.rr.min(3.0);
            let cr = self.ring(&rect(a0, ys + dw, xe - dw, a1), &[0.01, 0.01, 0.01, r], RingOpt { lo: vec![(A(0), INF), (A(1), INF), (A(2), INF), (W(0), INF), (W(1), INF)], ..Default::default() });
            let (qw, qd) = (xe - dw - a0, a1 - ys - dw);
            let dpk = self.ring(&rect(a0, ys + dw - 0.5, xe - dw + 0.5, a1), &[0.3, 0.3, 0.3, r], RingOpt::default()).poly(-0.26);
            let dpk = clip(&clip(&dpk, 0, -99.0, xe - dw - 0.02), 1, ys + dw + 0.02, 99.0);
            self.tier(&cr, 0, ct, true, s.ax, &[], Some(ct as f64 * qw * qd), Some(dpk));
            // where its walls run into the wings, a post closes the corner between the two set back windows
            for (x, y) in [(a0, ys + dw), (xe - dw, a1)] { let q = Wall::new([x + 0.32, y + 0.02], n2(-1.0, -1.0), n2(-1.0, 1.0), 0.48); self.face(&q, "Strip", 0.0, 0.48, 0.0, 0.0, cz - 0.5) }
            let mut skip = vec![];
            let mut tb = None;
            if let Some(w) = cr.walls[3].filter(|w| w.l > 6.0) {
                let j = w.n / 2;
                tb = Some(self.stairtower(&w, (j as f64 + 0.5) * w.b, w.b.min(3.8), 2.2, cz + 2.5, 0.4, 1.0, 2));
                skip.push((3, j));
            }
            // the yard behind: a green edge along both lot lines, open before the doors
            let (hx, hy) = (s.wd / 2.0, s.dp / 2.0);
            self.palm(-hx + 0.9, hy - 0.9, 0.045, 4.4, 1.0);
            let gate = |a: f64, b: f64, g: f64, h: f64| [(a, b.min(g - h)), (a.max(g + h), b)];
            let west = Wall::new([-hx, hy], [0.0, -1.0], [-1.0, 0.0], 2.0 * hy);
            let door = cr.walls[3].filter(|_| tb.is_some()).map_or(-9.0, |w| hy - w.p((w.n / 2) as f64 * w.b + w.b / 2.0, 0.0, 0.0)[1]);
            for (a, b) in gate(1.9, hy - yn - 1.2, door, 1.5) { if b - a > 1.6 { self.hedge(&west, a, b, -1.0, -0.2, 0.045, 0.45) } }
            let north = Wall::new([hx, hy], [-1.0, 0.0], [0.0, 1.0], 2.0 * hx);
            for (a, b) in gate(hx - xw + 1.2, 2.0 * hx - 1.9, hx - (a0 + xe - dw) / 2.0, 2.4) { if b - a > 1.6 { self.hedge(&north, a, b, -1.0, -0.2, 0.045, 0.45) } }
            self.floor0(&cr, &[], &[], None, &skip, true);
            let mut u = vec![rg.f().poly(0.75)];
            u.extend(ends.iter().map(|e| e.0.f().poly(0.75)));
            if let Some(t) = &tb { u.push(grow(t, 0.5)) }
            let mut d2 = Deck::new(&cr, cz, u);
            let (qx, qy) = ((a0 + xe - dw) / 2.0 + if tb.is_some() { 0.4 } else { 0.0 }, (ys + dw + a1) / 2.0);
            let (t, bw) = (if qd > qw { PI / 2.0 } else { 0.0 }, (qw.min(qd) - 3.6).min(3.8));
            let l = cl(qw.max(qd) * 0.5, bw + 0.8, 11.0);
            if bw > 1.5 {
                self.pool(qx, qy, cz, l, bw, t);
                for e in [-1.0, -0.33, 0.33, 1.0] { d2.t.push([qx + t.cos() * e * l * 0.36, qy + t.sin() * e * l * 0.36, bw / 2.0 + 0.6]) }
            }
            for i in [3, 4] { if let Some(q) = rg.walls[i].filter(|_| lt > ct) { for j in (0..q.n).step_by(2) { self.deckdoor(&q, (j as f64 + 0.5) * q.b, cz, 1.7) } } } // doors from the wings out to the pool
            self.furnish(&mut d2, &cr, -1.75, "HLLPLB", 8.max((cr.f().len / 7.0) as usize));
            self.fill(&mut d2, 9, None);
            kf = kf.min(((yb - c[1] - rd) / 9.5).max(0.5));
            fx = xe - dw / 2.0;
            fy = yb - 4.6 * kf - 0.8;
        } else {
            let b = bbox(&rg.poly(0.0));
            if ax { fx = (b[0] + b[2]) / 2.0; fy = b[3] - 4.8 * kf } else { fx = b[0] + 4.8 * kf; fy = (b[1] + b[3]) / 2.0 }
            if (if ax { fy - c[1] } else { c[0] - fx }) < rd + 3.6 * kf {
                let k = (if ax { b[3] - c[1] } else { c[0] - b[0] } - rd).max(0.42);
                kf = if k > 1.0 { 0.42 } else { k }
            }
        }
        let along = ell || ax;
        if (if along { yb - c[1] } else { c[0] - xa }) - rd > 5.0 {
            self.topdeck(lt as f64 * FL, fx, fy, if along { PI / 2.0 } else { PI }, kf, true);
            dk.t.push(if along { [fx, fy - 0.8 * kf, 4.4 * kf] } else { [fx + 0.8 * kf, fy, 4.4 * kf] });
        }
        self.furnish(&mut dk, &rg, -1.75, if ell { "HTBLLPL" } else { "HLLPLLB" }, 12.max((rg.f().len / 9.0) as usize));
        self.fill(&mut dk, 6, None);
        Some(Way { v: dr.arcwall(1, 0.5) })
    }
    // ================================================ SHAPE 3: two funnels
    fn twins(&mut self, s: &mut Site) -> Option<Way> {
        let (n_, ax) = (s.n, s.ax == 1);
        let b1 = (if n_ < 5 { n_ - 1 } else if n_ < 10 { n_ - 2 } else { n_ - 3 }).max(1);
        self.gh = if b1 > 1 { 3.4 } else { 3.0 };
        let gh = self.gh;
        s.r1 = s.r1.min((s.bw - 2.0) / 2.0);
        let (r1, rr) = (s.r1, s.rr);
        let rg = self.ring(&rect(s.x0, s.y0, s.x1, s.y1), &[r1, r1, rr, rr], RingOpt { pitch: &[2.75, 3.8], odd: true, big: &[0, 1], lo: vec![] });
        let (w, ws) = (rg.walls[0]?, rg.walls[3]?);
        let nc = if w.n < 5 { 1 } else if w.n < 13 { 3 } else { 5 };
        let j0 = (w.n - nc) / 2;
        let xc = (s.x0 + s.x1) / 2.0;
        let e = (s.bd * 0.24).min(2.2);
        let js = (ws.n - 1).min(ws.n / 2);
        let sk = if ws.b > 2.4 { vec![(3, js)] } else { vec![] };
        self.tier(&rg, 0, b1, true, s.ax, &[], None, None);
        let (sp_, top);
        if n_ > b1 {
            let half = (s.bw / 2.0 - r1).max(if s.bw < 14.0 { s.bw / 2.0 - 2.4 } else { 0.0 });
            let back = (s.bd * 0.14).min(1.5);
            let r = (half * 0.5).min((s.bd - e - back) * 0.4).min(2.4);
            let q = self.ring(&rect(xc - half, s.y0 + e, xc + half, s.y1 - back), &[r, r, r.min(1.8), r.min(1.8)], RingOpt { big: &[0, 1], ..Default::default() });
            top = self.bridge(&q, b1, n_, s.ax, true);
            sp_ = Some(q);
        } else { sp_ = None; top = FL }
        let sp = sp_.as_ref().unwrap_or(&rg);
        self.floor0(&rg, &[0, 1], &[], Some((0, j0, nc)), &sk, true);
        let tb = if sk.is_empty() { None } else { Some(self.stairtower(&ws, (js as f64 + 0.5) * ws.b, ws.b, (r1 - 0.5).min(2.2), b1 as f64 * FL + 2.75, 0.4, 1.0, 2)) };
        if let Some(q) = rg.walls[2].filter(|q| !q.tight) {
            let jb = if q.n < 6 { vec![q.n / 2] } else { vec![1, q.n - 2] };
            for j in jb { for f in 1..b1 { self.balcony(&q, (j as f64 + 0.5) * q.b, f as f64 * FL) } }
        }
        // the frontispiece: one glass block stair window between fins, portholes either side, rising through every deck
        // to a rounded stepped cap
        let (u0, u1) = (j0 as f64 * w.b, (j0 + nc) as f64 * w.b);
        let (uc, f0, zt, dp, l) = ((u0 + u1) / 2.0, 0.6, n_ as f64 * FL + 1.7, e + 1.7, u1 - u0);
        let cw = (l * 0.18).min(1.5);
        self.hide.push((vec![w.q(u1 - 0.03, f0 - 0.03), w.q(u1 - 0.03, -dp + 0.03), w.q(u0 + 0.03, -dp + 0.03), w.q(u0 + 0.03, f0 - 0.03)], gh + 0.05, zt - 0.03));
        self.slab(&w, "Wall", u0, u1, -dp, f0, gh, zt, "eub");
        let k = (l / 7.0).min(1.0);
        self.slab(&w, "Accent", u0 - 0.05, u1 + 0.05, f0 - 0.3, f0 + 0.05, zt - 1.25, zt - 0.8, "teu");
        let mut z = zt;
        for (i, (t, hh, m)) in [(-0.12, 0.42, "White"), (0.45 * k, 0.6, "Wall"), (1.05 * k, 0.5, "White")].into_iter().enumerate() {
            let p = roundslab(self.m.pick(20, 8, 4), &w, u0 + t, u1 - t, -dp + t.max(-0.12), f0 - t, [0.35, 0.9, 1.1][i]);
            self.m.prism(m, &p, z - if i == 0 { 0.3 } else { 0.0 }, z + hh, Some(if m == "White" { "Trim" } else { "White" }), if i == 0 { Some("White") } else { None });
            z += hh;
            if i == 1 { let y = grow(&p, 0.04); self.m.loft("Accent", &y, &y, z - 0.42, z - 0.18); self.m.loft("Accent", &y, &p, z - 0.18, z - 0.18) }
        }
        let (zc, zb) = (z, FL + 0.95);
        self.blockflat(&w, uc - cw, uc + cw, f0 + 0.03, zb, zt - 1.45, if self.h < 25.0 { 0.42 } else { 0.6 });
        for q in 1..n_ { let z = q as f64 * FL + HEAD; if zb < z && z < zt - 1.7 { self.slab(&w, "White", uc - cw, uc + cw, f0, f0 + 0.12, z - 0.02, z + 0.18, "tu") } }
        for t in [-1.0, 1.0] {
            self.foldfin(&w, uc + t * (cw + 0.2), 0.4, f0, f0 + 0.62, gh + 0.9, zt, 1.75, -dp + 0.75, 0.9);
            let end = if t > 0.0 { u1 } else { u0 };
            let q = (uc + t * (cw + 0.4) + end) / 2.0;
            let ro = ((end - uc - t * (cw + 0.4)).abs() / 2.0 - 0.34).min(0.62);
            if ro > 0.3 { for f in 1..n_ { self.porthole(&w, q, f as f64 * FL + (SILL + HEAD) / 2.0, ro, "Accent", f0) } }
        }
        self.foldfin(&w, uc, 0.44, f0, f0 + 0.4, zt - 1.35, zt, 2.9, -dp + 0.75, 0.3);
        let q = w.q(uc, -dp * 0.45);
        self.flagmast(q[0], q[1], zc - 0.1, 6.4);
        // the way in
        let g = -0.95;
        self.glass(&w, u0 + 0.3, u1 - 0.3, g, 0.12, gh);
        for u in [u0, u1] {
            self.slab(&w, "Wall", u - 0.42, u + 0.42, -1.7, f0, 0.0, gh, "e");
            self.slab(&w, "Pave", u - 0.47, u + 0.47, -1.6, f0 + 0.05, 0.0, 0.28, "te");
            self.slab(&w, "Accent", u - 0.45, u + 0.45, -1.6, f0 + 0.03, 0.28, 1.1, "te");
        }
        let nd = if l < 6.0 { 1 } else if l < 11.0 { 2 } else { 3 };
        for q in 0..nd {
            let c = uc + (q as f64 - (nd - 1) as f64 / 2.0) * 2.9;
            self.info.doors.insert(if q == 1 && nd == 3 { 0 } else { q }, w.q(c, g + 0.14));
            self.door(&w, c, g + 0.14, (l - 1.1).min(2.2), 2.4, gh, 2);
            if l > 3.2 { for t in [-1.22, 1.22] { self.slab(&w, "White", c + t - 0.1, c + t + 0.1, g, g + 0.32, 0.0, gh, "e") } }
        }
        self.slab(&w, "White", u0 + 0.4, u1 - 0.4, g, g + 0.42, 2.5, 2.62, "tu");
        if self.ground != 1 {
            self.slab(&w, "White", u0 - 0.1, u1 + 0.1, f0 - 0.4, f0 + 0.62, gh - 0.3, gh - 0.02, "teu");
            self.slab(&w, "Accent", u0 - 0.1, u1 + 0.1, f0 + 0.62, f0 + 0.66, gh - 0.3, gh - 0.02, "teu");
        }
        // roof and decks
        let b = bbox(&sp.poly(0.0));
        let (lb, wb, ym) = (b[3] - b[1], b[2] - b[0], (b[1] + b[3]) / 2.0);
        let mut py = vec![vec![w.q(u1, f0), w.q(u0, f0), w.q(u0, -dp - 0.3), w.q(u1, -dp - 0.3)]];
        if let Some(t) = &tb { py.push(grow(t, 0.5)) }
        let mut d3 = Deck::new(sp, top, py.clone());
        let (l1, l2) = if ax { (lb, wb) } else { (wb, lb) };
        if l1 > 32.0 && l2 > 13.0 {
            let o = [xc, if ax { ym + 2.0 } else { ym + 0.6 }];
            self.lounge(&mut d3, &|a, b| if ax { [o[0] + b, o[1] + a] } else { [o[0] + a, o[1] + b] }, l1 - if ax { 4.0 } else { 0.0 }, l2, n_, s.ax, PI / 2.0, if ax { 3.41 } else { 2.45 }, if ax { &[-1.0, 1.0] } else { &[1.0] });
        } else {
            let (kf, fu) = if ax { (cl((wb / 8.6).min(lb / 19.0), 0.5, 1.4), [[xc, ym - lb * 0.12], [xc, ym + lb * 0.27]]) } else { (cl((lb / 12.0).min(wb / 18.0), 0.5, 1.4), [[xc - wb * 0.24, ym + lb * 0.02], [xc + wb * 0.24, ym + lb * 0.02]]) };
            for p in fu { self.topdeck(top, p[0], p[1], PI / 2.0, kf, false); d3.t.push([p[0], p[1], 3.7 * kf]) }
            if ax && lb > 16.0 { for t in [-2.3, 2.3] { let (x, y) = (xc + t * kf, ym - lb * 0.12 - 4.4 * kf); self.cowl(x, y, top, -PI / 2.0, kf); d3.t.push([x, y, 0.8]) } }
            if wb > 20.0 && d3.put(xc, ym, 2.6) { self.bar(xc, ym, top) }
        }
        self.furnish(&mut d3, sp, if n_ > b1 { -1.5 } else { -1.75 }, "HLLPLL", 26);
        if wb > 20.0 { self.furnish(&mut d3, sp, -4.6, "TBT", 8) }
        self.fill(&mut d3, 8, Some(xc));
        if n_ > b1 {
            let mut u = vec![sp.f().poly(0.75)];
            u.extend(py.clone());
            let mut dk = Deck::new(&rg, b1 as f64 * FL, u);
            self.fill(&mut dk, 2, Some(xc)); // the long side decks are gardens first
            self.furnish(&mut dk, &rg, -1.75, if r1 > 4.5 { "HLLPLLB" } else { "HLLB" }, 99);
            for i in [1, 3] { if let Some(v) = sp.walls[i] {
                let (c, z) = (v.b * ((v.n / 2) as f64 + 0.5), b1 as f64 * FL);
                self.deckdoor(&v, c, z, 1.7);
                // a clipped hedge at the foot of the wall, two bays at a time, clear of the door and of the stair behind
                for j in (0..v.n).step_by(2) {
                    let (a, b) = (j as f64 * v.b + 0.15, ((j + 2).min(v.n)) as f64 * v.b - 0.15);
                    for (a, b) in if a < c && c < b { [(a, c - 1.2), (c + 1.2, b)] } else { [(a, b), (b, b)] } {
                        if b - a > 1.2 && !py.iter().any(|q| [a, b].iter().any(|u| { let t = v.q(*u, 1.0); inside(q, t[0], t[1]) })) { self.hedge(&v, a, b, 0.1, 0.95, z + 0.01, 0.3) }
                    }
                }
            } }
        }
        if s.ground == 1 { let r = (nc as f64 * w.b / 2.0 + 0.5).min(3.1); self.canopy(xc, -s.dp / 2.0 - 0.5 + r, r, gh - 0.1, false) }
        None
    }
    // ================================================ the pavement
    fn pavement(&mut self, s: &Site, way: Option<Way>) {
        let (w, d, gh) = (self.w, self.d, self.gh);
        self.m.prism("Pave", &rect(-w / 2.0, -d / 2.0, w / 2.0, d / 2.0), 0.0, 0.045, Some("Pave"), None);
        let tower = way.is_some();
        if let Some(way) = way {
            let c = way.v.q(0.0, 0.35);
            let r = w / 2.0 + 0.5 - c[0];
            if s.ground == 1 { self.canopy(c[0], c[1], r, gh - 0.1, false) }
            else { self.canopy(c[0], c[1], r.min(if s.ground == 2 { 2.6 } else { 2.2 }), if s.ground == 3 { gh + 0.06 } else { gh - 0.33 }, true) }
            let q = r.min(w / 2.0 - c[0] - 0.05);
            if self.m.near() { let p = round(c[0], c[1], q, 24); self.m.loft("Accent", &p, &p, 0.045, 0.1) }
            if self.m.l == 2 { self.disc("Accent", c[0], c[1], 0.15, q, 10); self.disc("Trim", c[0], c[1], 0.3, q * 0.88, 10) }
            if self.m.mid() { for (a, b, m) in [(1.0, 0.86, "Accent"), (0.86, 0.3, "Trim"), (0.3, 0.02, "Accent")] { self.m.loft(m, &round(c[0], c[1], q * a, 24), &round(c[0], c[1], q * b, 24), 0.1, 0.1) } }
        }
        if s.ground != 3 {
            if !tower { for x in [-w / 2.0 + 1.05, w / 2.0 - 1.05] { self.palm(x, -d / 2.0 + 1.05, 0.045, 4.0, 0.95) } }
            for (x, y) in [(-w / 2.0 + 0.85, if tower { -d / 2.0 + 0.85 } else { d / 2.0 - 0.85 }), (w / 2.0 - 0.85, d / 2.0 - 0.85)] { self.pot(x, y, 0.045, 0.55, 0.7); self.bush(x, y, 0.65, 0.62, 1.15) }
            return
        }
        // a raised timber terrace along the street
        let (ya, yb, zt) = (-d / 2.0 + 0.75, s.y0 + 1.2, 0.42);
        let t = self.ring(&rect(s.x0, ya, s.x1, yb), &[1.6, 1.6, 0.3, 0.3], RingOpt::default());
        self.m.prism("White", &t.poly(0.0), 0.0, zt, None, None);
        self.belt(&t.seg, &["Accent"], &[[0.03, 0.1], [0.03, 0.3]]);
        self.belt(&t.seg, &["White"], &[[0.0, zt], [0.06, zt], [0.06, zt + 0.06], [-0.2, zt + 0.06], [-0.2, zt]]);
        self.planks(&t.poly(-0.1), zt + 0.02, s.ax, 0.8);
        if let Some(f) = t.walls[0] {
            let (c, g) = (f.l / 2.0, 1.5);
            for q in 0..2 { self.slab(&f, "Trim", c - g, c + g, -0.05, 0.68 - 0.33 * q as f64, 0.0, 0.15 * (q + 1) as f64 + 0.02, "te") }
            self.slab(&f, "Trim", c - g, c + g, -0.25, 0.09, 0.0, zt + 0.075, "te");
            for (a, b) in [(0.1, c - g - 0.2), (c + g + 0.2, f.l - 0.1)] {
                let m = cnt((b - a) / 3.4).max(1);
                for q in 0..m { self.hedge(&f, a + (b - a) * q as f64 / m as f64 + 0.12, a + (b - a) * (q + 1) as f64 / m as f64 - 0.12, -0.75, -0.2, zt + 0.02, 0.42) }
            }
        }
        // tables either side of the steps
        let (l, xc, yy) = (s.x1 - s.x0 - 1.6, (s.x0 + s.x1) / 2.0, (ya + s.y0) / 2.0 + 0.07);
        let gap = if l > 7.0 { 1.7 } else { 0.0 };
        let half = l / 2.0 - gap;
        let m = cnt(half / 2.75).max(1);
        for e in [-1.0, 1.0] { for q in 0..m { let x = xc + e * (gap + half * (q as f64 + 0.5) / m as f64); self.table(x, yy, zt + 0.02, 4, 0.785); self.parasol(x, yy, zt + 0.02, 1.18, 2.5, "Fabric") } }
    }
}
