//! TALL ARCHES, after 130 William, New York (Adjaye Associates, 2022). Thick masonry, arches that change as they climb:
//! great arches at the street, two floor arches in the lower shaft, three floor arches higher up, one tall tier under an
//! open arched crown. Every other tier moves half a bay, and each tier leans out over the one below.
//!
//! Everything stands on one grid of bays (nx by ny) and tiers (`hr[i]` floors each). A shape is only a list of which bays
//! exist in which tier (`Plan`): closed ones `c`, open loggias `o`. `runs` turns a set of bays into straight walls; a wall
//! is drawn in its own measures (`Run`): u along it, w out of it, z up.
//!
//! LEVELS. Middle: the same walls with fewer corners to an arch, no thin bronze, no ribs. Far: a stack of like tiers is one
//! flat wall, and each opening is one flat dark shape a hand's breadth before it (`void`), in the mean colour of glass,
//! bronze and reveal (paint `Void`); only the open crowns keep their holes.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Board, Info, Lot, Tray};
use std::collections::BTreeSet;
use std::f64::consts::PI;

const FL: f64 = 3.55;
type Cell = (i32, i32);
type Set = BTreeSet<Cell>;
type Rc = (i32, i32, i32, i32);
fn cells(r: Rc) -> Set { (r.0..r.2).flat_map(|i| (r.1..r.3).map(move |j| (i, j))).collect() }
fn sum(v: &[i32]) -> i32 { v.iter().sum() }

/// A straight wall: its start, d along, o out, length, bays; s0/s1 +1 at an outer corner, -1 at an inner one, 0 where it runs on.
#[derive(Clone, Copy)]
struct Run { a: V2, d: V2, o: V2, l: f64, k: usize, b: f64, s0: f64, s1: f64, t0: f64, t1: f64, lab: bool, pl: bool, nl: bool }
impl Run {
    fn new(a: V2, d: V2, o: V2, l: f64, k: usize, s0: f64, s1: f64) -> Run { Run { a, d, o, l, k, b: l / k as f64, s0, s1, t0: 0.0, t1: 0.0, lab: false, pl: false, nl: false } }
    fn p(&self, u: f64, w: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * w, self.a[1] + self.d[1] * u + self.o[1] * w, z] }
    fn p2(&self, u: f64, w: f64) -> V2 { let p = self.p(u, w, 0.0); [p[0], p[1]] }
    fn u0(&self, w: f64) -> f64 { self.t0 - self.s0 * w }
    fn u1(&self, w: f64) -> f64 { self.l - self.t1 + self.s1 * w }
    /// the same wall seen from behind
    fn back(&self) -> Run { Run { t0: self.t1, t1: self.t0, ..Run::new(self.p2(self.l, 0.0), [-self.d[0], -self.d[1]], [-self.o[0], -self.o[1]], self.l, self.k, -self.s1, -self.s0) } }
    fn face(&self) -> f64 { self.o[1].atan2(self.o[0]) }
}
/// An arched opening: up one side, round the head, down the other.
fn curve(c: f64, r: f64, sill: f64, spring: f64, seg: usize) -> Vec<V2> {
    let mut v = vec![[c - r, sill]];
    v.extend((0..=seg).map(|i| { let t = PI * i as f64 / seg as f64; [c - r * t.cos(), spring + r * t.sin()] }));
    v.push([c + r, sill]);
    v
}
/// How high a round head stands x away from its middle.
fn spanz(r: f64, x: f64, sp: f64) -> f64 { sp + (r * r - x * x).max(0.0).sqrt() }
/// Tiers for `f` floors: twos below, threes in the upper third.
fn part(f: i32, k: f64) -> Vec<i32> {
    if f <= 0 { return vec![] }
    let far = |n: i32| (n as f64 - f as f64 * k).abs();
    let n = (0..=f / 3).filter(|n| (f - 3 * n) % 2 == 0).fold(-1, |b, n| if b < 0 || far(n) < far(b) { n } else { b }).max(0);
    let mut v = vec![2; ((f - 3 * n) / 2) as usize];
    v.extend(vec![3; n as usize]);
    v
}
/// The same with `s` tiers of great arches, `g` floors tall, set into the shaft at even distances: where they are.
fn staged(f: i32, k: f64, s: usize, g: i32) -> (Vec<i32>, Vec<usize>) {
    let s = (0..=s).rev().find(|s| *s == 0 || f - g * *s as i32 >= 6 * (*s as i32 + 1)).unwrap_or(0);
    let mut v = part(f - g * s as i32, k);
    let mut at: Vec<usize> = (1..=s).map(|q| v.len() * q / (s + 1)).collect();
    for p in at.iter().rev() { v.insert(*p, g) }
    for (q, p) in at.iter_mut().enumerate() { *p += q }
    (v, at)
}

const EO: f64 = 0.36; // how far the foot of a tier leans out
const GD: f64 = 0.94; // depth of the glass
const BR: f64 = 1.75; // depth of the belt loggia
const PAR: f64 = 1.0;
const BW: f64 = 0.10; // the base: great arches two bays wide
const BD: f64 = 1.1;
const BG: f64 = 1.25;
const FLR: f64 = 0.05;
/// The measures of a single pane for the wall shader: no floor lines, no mullions of its own.
const PANE: [V2; 4] = [[0.2, 1.0], [0.2, 3.0], [1.4, 3.0], [1.4, 1.0]];
const WK: f64 = 3.0; // clear depth of the arcade walk

struct B<'a> {
    m: &'a mut Mesh, rnd: Rand, info: Info, floors: f64, gr: u8,
    x: f64, y: f64, nx: i32, ny: i32, px: f64, py: f64, pm: f64, ax: bool,
    bf: i32, zb: f64, hr: Vec<i32>, cum: Vec<i32>,
    c: Vec<Set>, o: Vec<Set>, open: Vec<Set>, great: i32,
    /// tiers of great arches that part a tall shaft
    mids: Vec<usize>,
    /// corners to a window's round head at the near level: fewer where there are very many windows
    seg: usize, many: bool, few: bool,
}
/// Arcades that stand on a roof: level, bays, height.
type Low = Vec<(usize, Set, f64)>;

impl B<'_> {
    fn gx(&self, i: i32) -> f64 { -self.x + i as f64 * self.px }
    fn gy(&self, j: i32) -> f64 { -self.y + j as f64 * self.py }
    fn zr(&self, i: usize) -> f64 { self.zb + self.cum[i] as f64 * FL }
    fn rh(&self, i: usize) -> f64 { self.hr[i] as f64 * FL }
    fn rw(&self) -> usize { self.hr.len() }
    fn all(&self) -> Set { cells((0, 0, self.nx, self.ny)) }
    // ------------------------------------------------------------------ drawing on a wall
    fn q(&mut self, r: &Run, m: &str, a: V3, b: V3, c: V3, d: V3) {
        self.m.quad_uv(m, r.p(a[0], a[1], a[2]), r.p(b[0], b[1], b[2]), r.p(c[0], c[1], c[2]), r.p(d[0], d[1], d[2]), [[a[0], a[2]], [b[0], b[2]], [c[0], c[2]], [d[0], d[2]]], [0.0; 2])
    }
    /// A flat piece of wall w out, from u0 to u1.
    fn flat(&mut self, r: &Run, m: &str, u0: f64, u1: f64, w: f64, z0: f64, z1: f64) { self.q(r, m, [u0, w, z0], [u1, w, z0], [u1, w, z1], [u0, w, z1]) }
    /// The same, looking inwards.
    fn rear(&mut self, r: &Run, m: &str, u0: f64, u1: f64, w: f64, z0: f64, z1: f64) { self.q(r, m, [u1, w, z0], [u0, w, z0], [u0, w, z1], [u1, w, z1]) }
    fn glass(&mut self, r: &Run, m: &str, w: f64, z0: f64, z1: f64, a: f64, b: f64) {
        let top = self.floors * FL * 1.02;
        self.m.quad_uv(m, r.p(a, w, z0), r.p(b, w, z0), r.p(b, w, z1), r.p(a, w, z1), [[a, z0], [b, z0], [b, z1], [a, z1]], [b - a, top])
    }
    /// A moulding from depth w0 to w1 with mitred ends.
    fn band(&mut self, r: &Run, m: &str, w: [f64; 2], z: [f64; 2], under: bool, inner: bool) {
        let ([w0, w1], [z0, z1]) = (w, z);
        self.flat(r, m, r.u0(w1), r.u1(w1), w1, z0, z1);
        self.q(r, m, [r.u0(w1), w1, z1], [r.u1(w1), w1, z1], [r.u1(w0), w0, z1], [r.u0(w0), w0, z1]);
        if under { self.q(r, m, [r.u0(w0), w0, z0], [r.u1(w0), w0, z0], [r.u1(w1), w1, z0], [r.u0(w1), w1, z0]) }
        if inner { self.rear(r, m, r.u0(w0), r.u1(w0), w0, z0, z1) }
    }
    /// The far level's opening: one dark shape before the wall.
    fn void(&mut self, r: &Run, c: f64, ra: f64, sill: f64, spring: f64, w: f64) {
        // the glass lies deep: from above and from the side one sees the sill and one jamb first, so the dark part is smaller
        let side = r.d[1].abs() > 0.5;
        // (and from the south east, or from behind, more of it shows towards the corner that looks at the player)
        self.voids(r, "Void", c + if side { -0.35 } else { 0.35 }, self.dark(ra, if side { 0.36 } else { 0.26 }), sill + 1.5, spring, w)
    }
    /// How much of an opening half `r` wide looks dark from afar: narrow ones show mostly their jambs.
    fn dark(&self, r: f64, less: f64) -> f64 { (r - less * (3.7 / self.pm).sqrt()).max(r * 0.4) }
    #[allow(clippy::too_many_arguments)]
    fn voids(&mut self, r: &Run, m: &str, c: f64, ra: f64, sill: f64, spring: f64, w: f64) {
        // glass lies in the shade of its reveal: on the sunny sides its paint has to be darker to look the same
        let sun = r.o[0] < -0.5 || r.o[1] < -0.5;
        let m = match (m, sun) { ("Void", true) => "Void", ("Void", _) => "VoidE", ("VoidG", _) if !sun => "VoidGE", _ => m };
        let mut p = vec![[c - ra, sill], [c + ra, sill]];
        if self.few { p.extend([[c + ra, spring + ra * 0.86], [c - ra, spring + ra * 0.86]]) } else { p.extend([[c + ra, spring + ra * 0.2], [c + ra * 0.6, spring + ra * 0.92], [c - ra * 0.6, spring + ra * 0.92], [c - ra, spring + ra * 0.2]]) }
        let p: Vec<V3> = p.iter().map(|q| r.p(q[0], w, q[1])).collect();
        self.m.poly(m, &p);
    }
    /// A box on the wall. `skip`: b bottom, t top, e ends; it never has a back.
    fn bar(&mut self, r: &Run, m: &str, u: [f64; 2], w: [f64; 2], z: [f64; 2], skip: &str) {
        let ([u0, u1], [w0, w1], [z0, z1]) = (u, w, z);
        let mut s = [(u1 - u0).abs(), (w1 - w0).abs(), (z1 - z0).abs()];
        s.sort_by(|a, b| a.partial_cmp(b).unwrap());
        if s[1] < THIN[self.m.l as usize] { return }
        let was = self.m.fine;
        self.m.fine |= self.m.l == 0 && s[1] < FINE;
        self.flat(r, m, u0, u1, w1, z0, z1);
        if !skip.contains('t') { self.q(r, m, [u0, w1, z1], [u1, w1, z1], [u1, w0, z1], [u0, w0, z1]) }
        if !skip.contains('e') {
            self.q(r, m, [u1, w1, z0], [u1, w0, z0], [u1, w0, z1], [u1, w1, z1]);
            self.q(r, m, [u0, w0, z0], [u0, w1, z0], [u0, w1, z1], [u0, w0, z1]);
        }
        if !skip.contains('b') { self.q(r, m, [u0, w0, z0], [u1, w0, z0], [u1, w1, z0], [u0, w1, z0]) }
        self.m.fine = was;
    }
    /// The outline of a set of bays as straight runs (counter-clockwise), split where `label(inside, outside)` changes.
    fn runs(&self, s: &Set, label: impl Fn(Cell, Cell) -> bool) -> Vec<Run> {
        #[derive(Clone, Copy, PartialEq)]
        struct E { a: Cell, b: Cell, d: Cell, lab: bool }
        let cr = |a: Cell, b: Cell| (a.0 * b.1 - a.1 * b.0) as f64;
        let mut all: Vec<E> = vec![];
        for &(i, j) in s {
            for (a, b, d, out) in [((i, j), (i + 1, j), (1, 0), (i, j - 1)), ((i + 1, j), (i + 1, j + 1), (0, 1), (i + 1, j)), ((i + 1, j + 1), (i, j + 1), (-1, 0), (i, j + 1)), ((i, j + 1), (i, j), (0, -1), (i - 1, j))] {
                if !s.contains(&out) { all.push(E { a, b, d, lab: label((i, j), out) }) }
            }
        }
        // grouped by the corner they start from, in the order those corners turned up
        let mut left: Vec<E> = vec![];
        for e in &all { if !left.iter().any(|x| x.a == e.a) { left.extend(all.iter().filter(|x| x.a == e.a)) } }
        let mut out = vec![];
        while !left.is_empty() {
            let (mut u, mut ring) = (left[0], vec![]);
            while let Some(at) = left.iter().position(|x| *x == u) {
                left.remove(at);
                ring.push(u);
                let mut next: Option<E> = None;
                for v in left.iter().filter(|v| v.a == u.b) { if next.is_none_or(|n| cr(u.d, v.d) > cr(u.d, n.d)) { next = Some(*v) } }
                match next { Some(n) => u = n, None => break }
            }
            let mut g: Vec<Vec<E>> = vec![];
            for u in ring {
                match g.last_mut() { Some(l) if l[l.len() - 1].d == u.d && l[l.len() - 1].lab == u.lab => l.push(u), _ => g.push(vec![u]) }
            }
            if g.len() > 1 {
                let (f, l) = (g[0][0], *g[g.len() - 1].last().unwrap());
                if f.d == l.d && f.lab == l.lab { let mut t = g.pop().unwrap(); t.extend(&g[0]); g[0] = t }
            }
            for i in 0..g.len() {
                let (pv, nx) = (*g[(i + g.len() - 1) % g.len()].last().unwrap(), g[(i + 1) % g.len()][0]);
                let (f, l) = (g[i][0], g[i][g[i].len() - 1]);
                let (a, b) = ([self.gx(f.a.0), self.gy(f.a.1)], [self.gx(l.b.0), self.gy(l.b.1)]);
                let d = [f.d.0 as f64, f.d.1 as f64];
                out.push(Run { lab: f.lab, pl: pv.lab, nl: nx.lab, ..Run::new(a, d, [d[1], -d[0]], (b[0] - a[0]).hypot(b[1] - a[1]), g[i].len(), cr(pv.d, f.d), cr(f.d, nx.d)) });
            }
        }
        out
    }
    fn ring(&self, s: &Set) -> Vec<Run> { self.runs(s, |_, _| false) }
    // ------------------------------------------------------------------ arched walls
    /// Every bay is its own cast panel, a shade apart: which shade the one at c wears.
    fn tone(r: &Run, c: f64, seed: Option<i64>) -> &'static str {
        let Some(s) = seed else { return "Stone" };
        let k = |t: f64| round_even(t * 3.0) as i64;
        let h = (k(r.a[0] + r.d[0] * c) * 7349 + k(r.a[1] + r.d[1] * c) * 9151 + s * 3571).rem_euclid(9973);
        ["Stone", "Stone", "Stone", "Stone2", "Stone2", "Stone3", "Stone3"][((h * 17 / 5) % 7) as usize]
    }
    /// A wall with arched openings at `cs`. Its face runs from w.0 at the foot to w.1 at the head; reveals splay from r to ri
    /// over `dep`, their far edge moved along by `ds`.
    #[allow(clippy::too_many_arguments)]
    fn archwall(&mut self, r: &Run, z0: f64, z1: f64, cs: &[f64], a: Arch, wall: (f64, f64), dep: f64, seg: usize, seed: Option<i64>, ribs: bool) {
        let foot = z0;
        let w = |z: f64| wall.0 + (wall.1 - wall.0) * (z - foot) / (z1 - foot);
        // (from further off the strip under the sills is one piece, and a pier starts above it)
        let z00 = z0;
        let z0 = if self.m.mid() && !self.m.near() && a.sill > z00 + 0.01 { self.q(r, "Stone", [r.u0(w(z00)), w(z00), z00], [r.u1(w(z00)), w(z00), z00], [r.u1(w(a.sill)), w(a.sill), a.sill], [r.u0(w(a.sill)), w(a.sill), a.sill]); a.sill } else { z0 };
        for i in 0..=cs.len() {
            let (p, n) = (if i > 0 { Some(cs[i - 1]) } else { None }, cs.get(i).copied());
            let f = |z: f64| p.map_or_else(|| r.u0(w(z)), |c| c + a.r);
            let g = |z: f64| n.map_or_else(|| r.u1(w(z)), |c| c - a.r);
            let piece = |b: &mut Self, m: &str, l: [f64; 2], h: [f64; 2]| b.q(r, m, [l[0], w(z0), z0], [h[0], w(z0), z0], [h[1], w(z1), z1], [l[1], w(z1), z1]);
            match (p, n) {
                (Some(c), Some(d)) if seed.is_some() && self.m.near() => {
                    let (h, s, t) = ((c + d) / 2.0, Self::tone(r, c, seed), Self::tone(r, d, seed));
                    piece(self, s, [f(z0), f(z1)], [h, h]);
                    piece(self, t, [h, h], [g(z0), g(z1)]);
                    if ribs { // a cast rib on the pier, broad enough to be seen
                        let (e, o) = (0.17, 0.12);
                        for ((a, wa), (b, wb)) in [((-e, 0.0), (-e + 0.05, o)), ((-e + 0.05, o), (e - 0.05, o)), ((e - 0.05, o), (e, 0.0))] {
                            self.q(r, s, [h + a, w(z0) + wa, z0], [h + b, w(z0) + wb, z0], [h + b, w(z1) + wb, z1], [h + a, w(z1) + wa, z1]);
                        }
                    }
                }
                _ => { let m = p.or(n).map_or("Stone", |c| Self::tone(r, c, seed)); piece(self, m, [f(z0), f(z1)], [g(z0), g(z1)]) }
            }
        }
        for &c in cs {
            let m = Self::tone(r, c, seed);
            if a.sill > z0 + 0.01 { self.q(r, m, [c - a.r, w(z0), z0], [c + a.r, w(z0), z0], [c + a.r, w(a.sill), a.sill], [c - a.r, w(a.sill), a.sill]) }
            let (p, q) = (curve(c, a.r, a.sill, a.spring, seg), curve(c + a.ds, a.ri, a.silli, a.spring, seg));
            self.head(r, m, &p, z1, &w);
            for i in 0..p.len() - 1 { let (a, b, e, f) = (p[i], p[i + 1], q[i], q[i + 1]); self.q(r, "Reveal", [a[0], w(a[1]), a[1]], [e[0], -dep, e[1]], [f[0], -dep, f[1]], [b[0], w(b[1]), b[1]]) }
            if a.silli > z0 + 0.01 { self.q(r, "Sill", [c - a.r, w(a.sill), a.sill], [c + a.r, w(a.sill), a.sill], [c + a.ds + a.ri, -dep, a.silli], [c + a.ds - a.ri, -dep, a.silli]) }
        }
    }
    /// The wall over a round head: two fans, from the upper corners of the bay, that meet over its crown.
    fn head(&mut self, r: &Run, m: &str, p: &[V2], z1: f64, w: &dyn Fn(f64) -> f64) {
        let (n, at) = (p.len() - 2, |q: V2| r.p(q[0], w(q[1]), q[1]));
        let (top, l, h) = ([(p[1][0] + p[n][0]) / 2.0, z1], [p[1][0], z1], [p[n][0], z1]);
        let mid = 1 + (n - 1) / 2;
        for i in 1..n { let c = if i < mid { l } else { h }; self.m.poly_uv(m, &[at(p[i]), at(p[i + 1]), at(c)], &[p[i], p[i + 1], c], [0.0; 2]) }
        self.m.poly_uv(m, &[at(p[mid]), at(top), at(l)], &[p[mid], top, l], [0.0; 2]);
        self.m.poly_uv(m, &[at(p[mid]), at(h), at(top)], &[p[mid], h, top], [0.0; 2]);
    }
    /// A flat band that follows the inside of an arch (or the outside): its front, and its edge towards the opening.
    #[allow(clippy::too_many_arguments)]
    fn hoop(&mut self, r: &Run, m: &str, c: f64, ra: f64, sill: f64, spring: f64, w: [f64; 2], t: f64, seg: usize, out: bool) {
        let (mut p, mut q) = (curve(c, ra, sill, spring, seg), curve(c, if out { ra + t } else { ra - t }, sill, spring, seg));
        if out { std::mem::swap(&mut p, &mut q) }
        let [w0, w1] = w;
        // the edge towards the glass is only seen from close by
        let edge = out && self.m.mid() || self.m.near() && sill < 15.0;
        for i in 0..p.len() - 1 {
            let (a, b, e, f) = (p[i], p[i + 1], q[i], q[i + 1]);
            self.q(r, m, [a[0], w1, a[1]], [e[0], w1, e[1]], [f[0], w1, f[1]], [b[0], w1, b[1]]);
            if !edge { continue }
            if out { self.q(r, m, [a[0], w0, a[1]], [a[0], w1, a[1]], [b[0], w1, b[1]], [b[0], w0, b[1]]) }
            else { self.q(r, m, [e[0], w1, e[1]], [e[0], w0, e[1]], [f[0], w0, f[1]], [f[0], w1, f[1]]) }
        }
    }
    fn ro(&self, i: usize) -> f64 { (self.pm - if self.hr[i] < 3 { 0.98 } else { 0.94 }) / 2.0 } // (at a corner two reveals must not run into each other)
    fn ro_open(&self) -> f64 { (self.pm - 0.80) / 2.0 }
    fn centres(&self, k: usize, b: f64, shift: bool) -> Vec<f64> {
        if shift && k > if self.rw() > 3 { 1 } else { 3 } { (1..k).map(|q| q as f64 * b).collect() } else { (0..k).map(|q| (q as f64 + 0.5) * b).collect() }
    }
    fn shift(&self, i: usize) -> bool { (self.rw() - 1 - i) % 2 == 1 && self.hr[i] < 4 }
    /// The underside of a tier's lean.
    fn foot(&mut self, r: &Run, z: f64) { self.q(r, "Stone", [r.u0(0.0), 0.0, z], [r.u1(0.0), 0.0, z], [r.u1(EO), EO, z], [r.u0(EO), EO, z]) }
    fn shaftwall(&mut self, r: &Run, i: usize) {
        let (ra, side) = (self.ro(i), r.d[1].abs() > 0.5);
        let dep = if side { 0.70 } else { 0.82 };
        let ri = ra - if side { 0.20 } else { 0.28 };
        let ds = if side { 0.10 * r.d[1] } else { -0.08 * r.d[0] }; // on the long sides the far jamb opens up, so more glass shows
        let (z, h) = (self.zr(i), self.rh(i));
        let cs = self.centres(r.k, r.b, self.shift(i));
        let (sp, sl, si) = (z + h - 0.72 - ra, z + 0.45, z + 0.55);
        let seg = self.m.pick(self.seg, 4, 0);
        if self.m.l == 2 { for c in cs { self.void(r, c, ra * 0.96, sl, sp, EO / 2.0 + 0.12) } return }
        self.archwall(r, z, z + h, &cs, Arch { r: ra, ri, sill: sl, silli: si, spring: sp, ds }, (EO, 0.0), dep, seg, Some(i as i64), !self.many);
        self.foot(r, z);
        for c in cs {
            let (c, f) = (c + ds, -dep + 0.01);
            if self.m.near() && !self.many { self.hoop(r, "Bronze", c, ri, si, sp, [-GD, f], 0.13, seg, false) }
            if self.m.near() && !self.many { self.q(r, "Sill", [c - ri, -dep, si], [c + ri, -dep, si], [c + ri, -GD, si], [c - ri, -GD, si]) }
            for q in 1..self.hr[i] { let t = z + q as f64 * FL; self.bar(r, "Bronze", [c - ri + 0.1, c + ri - 0.1], [-GD, f - 0.02], [t - 0.22, t + 0.24], if self.m.near() && !self.many { "be" } else { "bet" }) }
            self.bar(r, "Bronze", [c - 0.045, c + 0.045], [-GD, f - 0.05], [si, sp + ri - 0.05], if self.many { "bte" } else { "bt" });
        }
    }
    /// The tall tier under the crown: arches two bays wide, like the ones at the street.
    fn greatwall(&mut self, r: &Run, i: usize) {
        // (a front with an odd number of bays has them a little closer together, not one cut in half)
        let n = r.k.div_ceil(2);
        let pitch = r.l / n as f64;
        let (ra, dep) = ((pitch / 2.0 - 0.72).max(r.b / 2.0 - 0.49).min(self.pm - 0.72), 0.86);
        let (ri, z, h) = (ra - 0.36, self.zr(i), self.rh(i));
        let cs: Vec<f64> = (0..n).map(|q| (q as f64 + 0.5) * pitch).collect();
        let (sp, sl, si, f) = (z + h - 0.95 - ra, z + 0.5, z + 0.65, -dep + 0.01);
        let seg = self.m.pick(if self.many { 8 } else { 12 }, 6, 0);
        if self.m.l == 2 { for c in cs { self.voids(r, "VoidG", c, self.dark(ra, 0.5), sl + 1.6, sp, EO / 2.0 + 0.12) } return }
        self.archwall(r, z, z + h, &cs, Arch { r: ra, ri, sill: sl, silli: si, spring: sp, ds: 0.0 }, (EO, 0.0), dep, seg, Some(i as i64), true);
        self.foot(r, z);
        for c in cs {
            self.hoop(r, "Bronze", c, ri, si, sp, [-GD - 0.1, f], 0.16, seg, false);
            self.q(r, "Sill", [c - ri, -dep, si], [c + ri, -dep, si], [c + ri, -GD - 0.1, si], [c - ri, -GD - 0.1, si]);
            for x in [-0.36, 0.36] { let x = x * ri; self.bar(r, "Bronze", [c + x - 0.08, c + x + 0.08], [-GD, f + 0.05], [si, spanz(ri - 0.08, x, sp)], "bt") }
            for x in [-0.68, 0.0, 0.68] { let x = x * ri; self.bar(r, "Bronze", [c + x - 0.035, c + x + 0.035], [-GD, f - 0.03], [si, spanz(ri - 0.08, x, sp)], "bt") }
            for q in 1..self.hr[i] {
                let t = z + q as f64 * FL;
                let hw = if t + 0.24 < sp { ri - 0.1 } else { spanz(ri - 0.1, t + 0.24 - sp, 0.0) };
                self.bar(r, "Bronze", [c - hw, c + hw], [-GD, f + 0.02], [t - 0.22, t + 0.24], "be");
            }
        }
    }
    /// A stepped cornice on an open arcade, with a cap over every pier.
    fn rim(&mut self, r: &Run, z: f64, th: f64) {
        if self.m.l == 2 { return self.band(r, "Trim", [-th - 0.16, 0.30], [z - 0.02, z + 0.60], true, true) }
        self.band(r, "Trim", [-th - 0.08, 0.16], [z - 0.02, z + 0.26], true, true);
        self.band(r, "Trim", [-th - 0.2, 0.36], [z + 0.26, z + 0.56], true, true);
        for q in 0..r.k { // (the next side draws the shared corner)
            if q == 0 && r.s0 <= 0.0 { continue }
            if q == 0 { let c = r.p(0.28, -0.28, 0.0); self.m.bx("Trim", c[0] - 0.62, c[1] - 0.62, z + 0.56, c[0] + 0.62, c[1] + 0.62, z + 0.80, "b"); continue }
            let u = q as f64 * r.b;
            self.bar(r, "Trim", [u - 0.36, u + 0.36], [-th - 0.12, 0.28], [z + 0.56, z + 0.72], "b");
            if self.m.near() { self.rear(r, "Trim", u - 0.36, u + 0.36, -th - 0.12, z + 0.56, z + 0.72) }
        }
    }
    /// An open arcade: you see the sky through it. `top`: 1 a crown's rim, 2 a loggia's coping, 0 nothing.
    #[allow(clippy::too_many_arguments)]
    fn screen(&mut self, r: &Run, z: f64, h: f64, cs: &[f64], ra: f64, ri: f64, spring: f64, th: f64, wall: (f64, f64), top: u8, seed: i64) {
        let a = Arch { r: ra, ri, sill: z, silli: z, spring: z + spring, ds: 0.0 };
        let seg = self.m.pick(if self.many { 6 } else { 8 }, 4, 2);
        if self.m.l == 2 && top != 1 { // a loggia from afar: a wall with openings the colour of its planting and paving
            let w = wall.0 / 2.0;
            self.flat(r, "Stone", r.u0(w), r.u1(w), w, z, z + h);
            for c in cs { self.voids(r, "VoidL", *c, ra * 0.8, z + 0.5, z + spring, w + 0.12) }
            if top == 2 { self.lid(r, [-th - 0.05, 0.24], [z + h - 0.02, z + h + 1.0]) }
            return;
        }
        let wall = if self.m.l == 2 { (wall.0 / 2.0, wall.0 / 2.0) } else { wall };
        self.archwall(r, z, z + h, cs, a, wall, th, seg, Some(seed), false);
        let back: Vec<f64> = cs.iter().rev().map(|c| r.l - c).collect();
        self.archwall(&r.back(), z, z + h, &back, Arch { r: ri, ..a }, (th, th), -th, seg, None, false);
        match top {
            1 => self.rim(r, z + h, th),
            2 => { self.band(r, "Stone", [-th + 0.06, 0.10], [z + h - 0.02, z + h + 0.76], true, true); self.band(r, "Trim", [-th - 0.08, 0.30], [z + h + 0.76, z + h + 1.0], true, true) }
            _ => {}
        }
        let e = wall.0;
        self.foot(r, z);
        if e > 0.2 { self.q(r, "Pave", [r.u0(e), e, z], [r.u1(e), e, z], [r.u1(0.0), 0.0, z + 0.02], [r.u0(0.0), 0.0, z + 0.02]) }
    }
    /// A stone parapet with a pale coping as one piece.
    fn lid(&mut self, r: &Run, w: [f64; 2], z: [f64; 2]) {
        let ([w0, w1], [z0, z1]) = (w, z);
        self.flat(r, "Stone", r.u0(w1), r.u1(w1), w1, z0, z1 - 0.2);
        self.flat(r, "Trim", r.u0(w1), r.u1(w1), w1, z1 - 0.2, z1);
        self.q(r, "Trim", [r.u0(w1), w1, z1], [r.u1(w1), w1, z1], [r.u1(w0), w0, z1], [r.u0(w0), w0, z1]);
        self.rear(r, "Stone", r.u0(w0), r.u1(w0), w0, z0, z1);
    }
    /// Paving over a set of bays; `down` gives it an underside.
    fn floors(&mut self, s: &Set, z: f64, down: bool) {
        for j in 0..self.ny {
            let mut i = 0;
            while i < self.nx {
                if !s.contains(&(i, j)) { i += 1; continue }
                let mut e = i;
                while s.contains(&(e, j)) { e += 1 }
                let (x0, x1, y0, y1) = (self.gx(i), self.gx(e), self.gy(j), self.gy(j + 1));
                self.m.quad("Pave", [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
                if down && self.m.mid() { let z = z - 0.5; self.m.quad("Reveal", [x0, y1, z], [x1, y1, z], [x1, y0, z], [x0, y0, z]) }
                i = e;
            }
        }
    }
    /// A row of open loggias with glass behind, where the lower volume of shape 1 ends.
    fn loggiarow(&mut self, r: &Run, i: usize) {
        let (z, h, ra) = (self.zr(i), self.rh(i), self.ro(i) + 0.03);
        let cs = self.centres(r.k, r.b, self.shift(i));
        self.screen(r, z, h, &cs, ra, ra - 0.26, h - 0.75 - ra, 0.62, (EO, 0.0), 0, i as i64);
        self.glass(r, "Glass", -BR, z, z + h, r.u0(-BR), r.u1(-BR));
        let (q, t) = (-BR - 0.1, z + h - 0.03);
        self.q(r, "Reveal", [r.u0(q), q, t], [r.u1(q), q, t], [r.u1(-0.1), -0.1, t], [r.u0(-0.1), -0.1, t]);
        for n in 1..self.hr[i] { let t = z + n as f64 * FL; self.band(r, "Bronze", [-BR, -BR + 0.14], [t - 0.25, t + 0.25], true, false) }
        for c in cs {
            self.bar(r, "Trim", [c - ra + 0.1, c + ra - 0.1], [-0.62, -0.12], [z, z + 0.55], "be");
            self.bar(r, "Green", [c - ra + 0.2, c + ra - 0.2], [-0.55, -0.2], [z + 0.55, z + 0.95], "b");
            for t in [-0.75, 0.75] { self.bar(r, "Bronze", [c + t - 0.05, c + t + 0.05], [-BR, -BR + 0.12], [z, z + h - 0.6], "bt") }
        }
    }
    fn parapet(&mut self, s: &Set, z: f64, wall: &Set) {
        for mut r in self.runs(s, |_, b| wall.contains(&b)) {
            if r.lab { continue }
            if r.pl { r.s0 = 0.0 }
            if r.nl { r.s1 = 0.0 }
            if self.m.l == 2 { self.lid(&r, [-0.40, 0.40], [z - 0.5, z + PAR + 0.24]); continue }
            self.band(&r, "Stone", [-0.34, 0.34], [z - 0.5, z + PAR], true, true);
            self.band(&r, "Trim", [-0.42, 0.44], [z + PAR, z + PAR + 0.24], true, true);
        }
    }
    // ------------------------------------------------------------------ small things
    fn lathe(&mut self, m: &str, x: f64, y: f64, z: f64, prof: &[V2], n: usize, cap: bool) {
        let n = self.m.pick(n, n.min(6), 5);
        for w in prof.windows(2) { self.m.loft(m, &ngon(x, y, w[0][0], n, 0.5), &ngon(x, y, w[1][0], n, 0.5), z + w[0][1], z + w[1][1]) }
        if cap { let l = prof[prof.len() - 1]; let p: Vec<V3> = ngon(x, y, l[0], n, 0.5).iter().map(|q| at(*q, z + l[1])).collect(); self.m.poly(m, &p) }
    }
    /// The underside of a round thing.
    fn under(&mut self, m: &str, x: f64, y: f64, z: f64, r: f64, n: usize) { if self.m.l > 0 { return } let p: Vec<V3> = ngon(x, y, r, n, 0.5).iter().rev().map(|q| at(*q, z)).collect(); self.m.poly(m, &p) }
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64, n: usize) {
        let j = self.rnd.uniform(0.88, 1.12);
        if self.m.near() && (self.many || z > 6.0) { // (rounder ones only beside the pavement)
            return self.lathe("Leaf", x, y, z, &[[r * 0.75, 0.0], [r * j, h * 0.45], [r * 0.4, h]], n.min(6), true) }
        if self.m.near() { return self.lathe("Leaf", x, y, z, &[[r * 0.6, 0.0], [r * j, h * 0.35], [r * 0.84 * j, h * 0.7], [r * 0.3, h]], n, true) }
        if self.m.mid() { self.lathe("Leaf", x, y, z, &[[r * j, 0.0], [r * j * 0.6, h * 0.95]], 5, true) }
    }
    fn tree(&mut self, x: f64, y: f64, z: f64, k: f64) {
        let k = k * self.rnd.uniform(0.86, 1.12);
        if self.m.l == 2 { return self.lathe("Leaf", x, y, z, &[[0.2 * k, 1.0 * k], [1.35 * k, 2.7 * k], [0.9 * k, 3.9 * k]], 5, true) }
        self.lathe("Bronze", x, y, z, &[[0.13 * k, 0.0], [0.1 * k, 1.9 * k]], 5, false);
        self.under("Leaf", x, y, z + 1.6 * k, 0.45 * k, 9);
        if self.m.l == 1 { return self.lathe("Leaf", x, y, z + 1.6 * k, &[[0.45 * k, 0.0], [1.4 * k, 0.9 * k], [1.2 * k, 1.9 * k], [0.4 * k, 2.6 * k]], 6, true) }
        self.lathe("Leaf", x, y, z + 1.6 * k, &[[0.45 * k, 0.0], [1.15 * k, 0.45 * k], [1.4 * k, 1.2 * k], [1.15 * k, 2.0 * k], [0.4 * k, 2.6 * k]], 9, true);
    }
    /// A stone bed with a hedge in it, and bushes every `step` metres (0: none).
    fn bed(&mut self, p: [f64; 4], z: f64, h: f64, g: f64, step: f64) {
        let [x0, y0, x1, y1] = p;
        if self.m.mid() {
            self.m.bx("Trough", x0, y0, z, x1, y1, z + h, "b");
            self.m.bx("Green", x0 + 0.13, y0 + 0.13, z + h, x1 - 0.13, y1 - 0.13, z + h + g, "b");
        } else if (x1 - x0).min(y1 - y0) > 0.8 {
            let t = z + h + g; // (its sides are less than a pixel)
            self.m.quad("Green", [x0, y0, t], [x1, y0, t], [x1, y1, t], [x0, y1, t]);
        }
        if step <= 0.0 { return }
        let lx = x1 - x0 > y1 - y0;
        let n = round_even((x1 - x0).max(y1 - y0) / step).max(1.0) as usize;
        for q in 0..n {
            let t = (q as f64 + 0.5) / n as f64;
            let hh = 1.0 + 0.5 * self.rnd.random();
            self.bush(x0 + (x1 - x0) * if lx { t } else { 0.5 }, y0 + (y1 - y0) * if lx { 0.5 } else { t }, z + h + g - 0.15, ((x1 - x0).min(y1 - y0) * 0.48).min(0.62), hh, 7);
        }
    }
    /// A bronze wall lantern on a bracket.
    fn lantern(&mut self, r: &Run, u: f64, w: f64, z: f64) {
        let (h, a) = (0.95, 0.17);
        if self.m.l > 0 { return self.bar(r, "Glow", [u - a, u + a], [w - a, w + a], [z, z + h], "b") }
        self.bar(r, "Gold", [u - 0.05, u + 0.05], [0.1, w], [z + h + 0.1, z + h + 0.2], "");
        self.bar(r, "Gold", [u - a - 0.05, u + a + 0.05], [w - a - 0.05, w + a + 0.05], [z + h - 0.08, z + h + 0.1], "");
        self.bar(r, "Glow", [u - a + 0.03, u + a - 0.03], [w - a + 0.03, w + a - 0.03], [z + 0.1, z + h - 0.08], "");
        self.bar(r, "Gold", [u - a, u + a], [w - a, w + a], [z, z + 0.1], "");
        self.rear(r, "Glow", u - a + 0.03, u + a - 0.03, w - a + 0.03, z + 0.1, z + h - 0.08);
    }
    fn rod(&mut self, p: V3, q: V3) {
        let d = sub(q, p);
        let l = dot(d, d).sqrt();
        let z = mul(d, 1.0 / l);
        let x = norm(cross([0.0, 0.0, 1.0], z));
        self.m.obox("Gold", p, x, cross(z, x), z, 0.07, 0.07, l, "bt");
    }
    /// A stone trough with clipped shrubs of uneven height.
    fn trough(&mut self, r: &Run, u: [f64; 2], w: [f64; 2], z: f64, h: f64, step: f64) {
        let ([a, b], [w0, w1]) = (u, w);
        if self.m.mid() {
            self.bar(r, "Trough", u, w, [z, z + h], "t");
            self.rear(r, "Trough", a, b, w0, z, z + h);
            self.q(r, "Trough", [a, w1, z + h], [b, w1, z + h], [b, w0, z + h], [a, w0, z + h]);
            self.bar(r, "Green", [a + 0.12, b - 0.12], [w0 + 0.1, w1 - 0.1], [z + h, z + h + 0.08], "b");
        }
        let n = round_even((b - a) / step).max(1.0);
        let rr = ((w1 - w0) * 0.52).min((b - a) / n * 0.56);
        for q in 0..n as usize {
            let p = r.p2(a + (b - a) * (q as f64 + 0.5) / n, (w0 + w1) / 2.0);
            let (rb, hb) = (rr * self.rnd.uniform(0.9, 1.1), self.rnd.uniform(0.6, 1.25));
            self.bush(p[0], p[1], z + h + 0.02, rb, hb, 6);
        }
    }
}
/// An arched opening in a wall: half its width at the face and at the back of its reveal, sill and spring heights, and how
/// far the back is moved along.
#[derive(Clone, Copy)]
struct Arch { r: f64, ri: f64, sill: f64, silli: f64, spring: f64, ds: f64 }

// ---------------------------------------------------------------------- the base: great arches two bays wide
#[derive(Clone, Copy, PartialEq)]
enum Fill { Arcade, Shop, Grand, Window, Service }
struct Base { gr: f64, gi: f64, sp: f64, hall: bool }

impl B<'_> {
    fn base(&self) -> Base { let gr = self.pm - 0.85; Base { gr, gi: gr - 0.45, sp: self.zb - 1.35 - gr, hall: self.bf > 4 } }
    fn door_at(&mut self, r: &Run, u: f64, w: f64) {
        if r.o[0] < -0.5 || r.o[1] > 0.5 { return }
        self.info.doors.push(r.p2(u, w)) // (the south front comes first)
    }
    /// A blank sign board: a plain flat front, w1 out.
    fn sign(&mut self, r: &Run, u: [f64; 2], w: [f64; 2], z: [f64; 2]) {
        self.bar(r, "Sign", u, w, z, "");
        let (bw, bh) = (u[1] - u[0], z[1] - z[0]);
        if bw < 1.6 || bh < 0.35 { return }
        let p = r.p2((u[0] + u[1]) / 2.0, w[1]);
        self.info.boards.push(Board { x: p[0], y: p[1], z: (z[0] + z[1]) / 2.0, face: r.face(), w: bw, h: bh });
    }
    /// Bronze window in a great arch from z0 up: three lights and a slim edge at every floor; the five floor base has one tall
    /// screen with a single band.
    fn window(&mut self, r: &Run, c: f64, z0: f64) {
        let sg = self.m.pick(12, 6, 4);
        let Base { gi, sp, hall, .. } = self.base();
        let (g, f) = (-BG, -BD + 0.02);
        self.hoop(r, "Bronze", c, gi, z0, sp, [g, f], 0.2, sg, false);
        let t = if hall { 0.06 } else { 0.09 };
        for x in if hall { &[-0.5, 0.0, 0.5][..] } else { &[-0.36, 0.36] } { let x = x * gi; self.bar(r, "Bronze", [c + x - t, c + x + t], [g, f + 0.05], [z0, spanz(gi - 0.1, x, sp)], "bt") }
        for x in if hall { &[-0.75, -0.25, 0.25, 0.75][..] } else { &[-0.68, 0.0, 0.68] } { let x = x * gi; self.bar(r, "Bronze", [c + x - 0.035, c + x + 0.035], [g, f - 0.04], [z0, spanz(gi - 0.1, x, sp)], "bt") }
        // (a tall hall has a band at its door height and one more every three floors)
        for q in 1..if hall { self.bf - 2 } else { self.bf } {
            if hall && q % 3 != 1 { continue }
            let z = q as f64 * FL + if hall { 0.9 } else { 0.0 };
            if hall && (z - sp).abs() < 2.0 { continue }
            if z - 0.3 < z0 + 1.0 { continue }
            let hw = if z + 0.25 < sp { gi - 0.1 } else { spanz(gi - 0.1, z + 0.25 - sp, 0.0) };
            if hw > 0.8 { self.bar(r, "Bronze", [c - hw, c + hw], [g, f + 0.12], [z - 0.25, z + 0.25], "be") }
        }
        if hall { self.bar(r, "Bronze", [c - gi + 0.1, c + gi - 0.1], [g, f + 0.08], [sp - 0.09, sp + 0.09], "be") }
    }
    /// The plinth round the foot of a pier between two openings (ua, ub: their edges at the face).
    /// Beside a portal (`port`) it stays out of the opening.
    fn pier(&mut self, r: &Run, ua: f64, ub: f64, port: [bool; 2]) {
        if self.m.l == 2 { return }
        let g = 0.09;
        let [(a0, a1), (b0, b1)] = port.map(|p| if p { (-0.05, -0.05) } else { (g, 0.45 + g) });
        let p = [r.p2(ua - a0, BW + g), r.p2(ub + b0, BW + g), r.p2(ub + b1, -BD - g), r.p2(ua - a1, -BD - g)];
        self.m.prism("Plinth", &p, 0.0, 0.75, Some("Plinth"), None);
    }
    /// The same at the corner of two fronts.
    fn cpier(&mut self, r: &Run, q: &Run, port: [bool; 2]) {
        if self.m.l == 2 { return }
        let (g, gr) = (0.09, self.base().gr);
        let (a, b) = (r.l - (r.b - gr), q.b - gr);
        let [(a0, a1), (b0, b1)] = port.map(|p| if p { (-0.05, -0.05) } else { (g, 0.45 + g) });
        let p = [r.p2(a - a0, BW + g), r.p2(r.l + BW + g, BW + g), q.p2(b + b0, BW + g), q.p2(b + b1, -BD - g), r.p2(a - a1, -BD - g)];
        self.m.prism("Plinth", &p, 0.0, 0.75, Some("Plinth"), None);
    }
    /// Two bronze leaves in a frame, `w` wide and `h` high over z0; g the glass, f the face of the bronze round it.
    #[allow(clippy::too_many_arguments)]
    fn door(&mut self, r: &Run, c: f64, w: f64, z0: f64, h: f64, g: f64, f: f64) {
        self.bar(r, "Bronze", [c - w / 2.0 - 0.12, c + w / 2.0 + 0.12], [g, f + 0.08], [h, h + 0.22], "");
        for s in [-1.0, 1.0] { let u = c + s * w / 2.0; self.bar(r, "Bronze", [u - 0.1, u + 0.1], [g, f + 0.08], [z0, h], "b") }
        self.bar(r, "Bronze", [c - 0.06, c + 0.06], [g, f + 0.02], [z0, h], "b");
        self.bar(r, "Bronze", [c - w / 2.0, c + w / 2.0], [g, f - 0.01], [z0, z0 + 0.35], "b");
        for s in [-1.0, 1.0] { let u = c + s * 0.17; self.bar(r, "Trim", [u - 0.025, u + 0.025], [f + 0.02, f + 0.1], [z0 + 0.95, z0 + 1.95], "") }
    }
    /// One great door: a pale arch ring, three orders stepping back, a pale door surround, a bronze screen above, a canopy
    /// hung on two rods.
    fn grand(&mut self, rn: &Run, c: f64) {
        let sg = self.m.pick(12, 6, 4);
        let Base { gr, sp, hall, .. } = self.base();
        let zb = self.zb;
        self.hoop(rn, "Trim", c, gr, FLR, sp, [BW - 0.02, BW + 0.30], 0.62, sg, true);
        let (mut r, mut w, mut w0) = (gr, BW, BW + 0.30);
        let steps = |b: &mut Self, m: &str, r: f64, w0: f64, w1: f64| {
            let a = curve(c, r, FLR, sp, sg);
            for e in a.windows(2) { b.q(rn, m, [e[0][0], w0, e[0][1]], [e[0][0], w1, e[0][1]], [e[1][0], w1, e[1][1]], [e[1][0], w0, e[1][1]]) }
        };
        for (dr, dw, m) in [(0.36, 0.50, "Trim"), (0.36, 0.50, "Reveal"), (0.34, 0.45, "Trim")] {
            steps(self, m, r, w0, w - dw);
            w -= dw;
            w0 = w;
            let (a, q) = (curve(c, r, FLR, sp, sg), curve(c, r - dr, FLR, sp, sg));
            for i in 0..a.len() - 1 { let (a, b, e, f) = (a[i], a[i + 1], q[i], q[i + 1]); self.q(rn, m, [a[0], w, a[1]], [e[0], w, e[1]], [f[0], w, f[1]], [b[0], w, b[1]]) }
            r -= dr;
        }
        let g = w - 0.55;
        let (f, z0) = (g + 0.14, FLR + 0.13);
        let (hd, dh) = if hall { (5.0, 3.5) } else { (4.0, 3.0) };
        steps(self, "Bronze", r, w0, g);
        self.glass(rn, "Lobby", g, FLR, zb - 0.6, c - r - 0.1, c + r + 0.1);
        self.q(rn, "Pave", [c - gr, BW, z0], [c + gr, BW, z0], [c + gr, g, z0], [c - gr, g, z0]);
        self.bar(rn, "Pave", [c - gr, c + gr], [BW, BW + 0.6], [0.0, z0], "b");
        self.hoop(rn, "Bronze", c, r, FLR, sp, [g, f], 0.2, sg, false);
        let js = 0.30;
        for u in [[c - r, c - r + js], [c + r - js, c + r]] { self.bar(rn, "Trim", u, [g, f + 0.24], [z0, hd - 0.5], "b") }
        self.bar(rn, "Trim", [c - r, c + r], [g, f + 0.30], [hd - 0.5, hd - 0.02], "");
        let ri = r - js;
        if ri > 1.35 { for s in [-1.0, 1.0] { self.door(rn, c + s * ri * 0.5, ri * 0.80, z0, dh, g, f) } } else { self.door(rn, c, ri * 1.7, z0, dh, g, f) }
        self.door_at(rn, c, BW);
        self.bar(rn, "Glow", [c - ri + 0.1, c + ri - 0.1], [g, f + 0.06], [dh + 0.3, hd - 0.6], "");
        self.bar(rn, "Gold", [c - ri, c + ri], [g, f + 0.10], [dh + 0.22, dh + 0.30], "");
        for q in -2..=2 { let x = q as f64 * r * 0.32; let t = if q == 0 { 0.09 } else { 0.05 }; self.bar(rn, "Bronze", [c + x - t, c + x + t], [g, f], [hd, spanz(r - 0.1, x, sp)], "bt") }
        if hall { self.bar(rn, "Bronze", [c - r + 0.1, c + r - 0.1], [g, f + 0.05], [sp - 0.1, sp + 0.1], "be") }
        // the canopy: a thick slab with a lit edge, hung from the arch ring on two rods
        let (e, a, b) = (gr + 0.42, BW + 0.34, BW + 1.08);
        self.bar(rn, "Bronze", [c - r + 0.02, c + r - 0.02], [g, a], [hd, hd + 0.26], "");
        self.bar(rn, "Bronze", [c - e, c + e], [a, b - 0.08], [hd, hd + 0.30], "");
        self.q(rn, "Glow", [c - e + 0.15, a + 0.1, hd - 0.012], [c + e - 0.15, a + 0.1, hd - 0.012], [c + e - 0.15, b - 0.2, hd - 0.012], [c - e + 0.15, b - 0.2, hd - 0.012]);
        // (its lid is glazed between bronze ribs: from above it is the first thing one sees of the door)
        for (u, w) in [(c - r + 0.06, [g + 0.3, a]), (c - e + 0.12, [a, b - 0.2])] {
            let (v, z) = (2.0 * c - u, hd + 0.36);
            self.m.quad_uv("Glass", rn.p(u, w[1], z), rn.p(v, w[1], z), rn.p(v, w[0], z), rn.p(u, w[0], z), PANE, [9.0, 99.0]);
        }
        for q in -2..=2 { let u = c + q as f64 * (r - 0.1) / 2.0; self.bar(rn, "Bronze", [u - 0.055, u + 0.055], [g, b - 0.1], [hd + 0.30, hd + 0.43], "b") }
        self.bar(rn, "Bronze", [c - e, c + e], [a - 0.08, a + 0.05], [hd + 0.30, hd + 0.42], "b");
        self.bar(rn, "Trim", [c - e - 0.03, c + e + 0.03], [b - 0.08, b], [hd + 0.12, hd + 0.44], "");
        self.bar(rn, "Glow", [c - e, c + e], [b - 0.08, b - 0.02], [hd, hd + 0.12], "");
        for s in [-1.0, 1.0] {
            let u = c + s * (gr + 0.24);
            self.rod(rn.p(u, b - 0.2, hd + 0.34), rn.p(u, BW + 0.28, hd + 2.1));
            self.bar(rn, "Gold", [u - 0.12, u + 0.12], [BW + 0.28, BW + 0.38], [hd + 1.98, hd + 2.22], "");
        }
        // a lamp hangs in the arch
        let k = if hall { 1.75 } else { 1.0 };
        let z = if hall { (sp - 0.4).min(9.2) } else { (sp + 0.3).min(7.6) };
        let cz = -0.6;
        self.bar(rn, "Gold", [c - 0.03, c + 0.03], [cz - 0.03, cz + 0.03], [z + 1.2 * k, spanz(gr - 0.4, 0.0, sp)], "");
        self.lamp(rn, c, cz, z, k);
        for s in [-1.0, 1.0] { let u = s * (gr + 0.94); self.lantern(rn, c + if u < rn.b { u } else { s * (rn.b - 0.05) }, BW + 0.45, 3.0) }
    }
    fn lamp(&mut self, r: &Run, c: f64, w: f64, z: f64, k: f64) {
        let a = 0.3 * k;
        self.bar(r, "Glow", [c - a, c + a], [w - a, w + a], [z + 0.1 * k, z + k], "");
        self.rear(r, "Glow", c - a, c + a, w - a, z + 0.1 * k, z + k);
        for (t, z0, z1) in [(1.27, 1.0, 1.2), (1.14, 0.0, 0.1)] { self.bar(r, "Gold", [c - a * t, c + a * t], [w - a * t, w + a * t], [z + z0 * k, z + z1 * k], "") }
        for s in [-a, a] { for t in [-a, a] { self.bar(r, "Gold", [c + s - 0.05, c + s + 0.05], [w + t - 0.05, w + t + 0.05], [z + 0.1 * k, z + k], "") } }
    }
    fn shop(&mut self, r: &Run, c: f64, n: usize) {
        let hw = self.base().gi;
        let (g, f, z) = (-BG, -BD + 0.02, 3.2);
        self.window(r, c, 4.5);
        self.bar(r, "Bronze", [c - hw, c + hw], [g, f + 0.05], [z, 3.55], "");
        self.sign(r, [c - hw + 0.12, c + hw - 0.12], [f + 0.05, f + 0.2], [3.6, 4.38]);
        self.bar(r, "Bronze", [c - hw, c + hw], [g, f + 0.1], [4.38, 4.56], "");
        let dx = if n % 2 == 1 { -1.0 } else { 1.0 } * hw * 0.62;
        self.door(r, c + dx, 1.7, FLR, 2.75, g, f);
        self.door_at(r, c + dx, BW);
        let (a, b) = if dx > 0.0 { (c - hw, c + dx - 0.95) } else { (c + dx + 0.95, c + hw) };
        self.bar(r, "Plinth", [a, b], [g, f + 0.12], [0.0, 0.6], "b");
        for x in [(a + b) / 2.0, a + 0.05, b - 0.05] { self.bar(r, "Bronze", [x - 0.05, x + 0.05], [g, f], [0.6, z], "bt") }
        // the awning: sloping cloth with a valance and closed cheeks
        let (x0, x1, w0, w1, zt, zb) = (c - hw + 0.05, c + hw - 0.05, f + 0.2, BW + 0.95, 3.55, 2.95);
        for (x, sg) in [(x0, -1.0), (x1, 1.0)] {
            for (s, d) in [(sg, 0.0), (-sg, -0.02 * sg)] {
                if s != sg && !self.m.near() { continue }
                let q = [[x + d, w1, zb - 0.28], [x + d, w0, zt - 0.3], [x + d, w0, zt], [x + d, w1, zb]];
                if s > 0.0 { self.q(r, "Awning", q[0], q[1], q[2], q[3]) } else { self.q(r, "Awning", q[1], q[0], q[3], q[2]) }
            }
        }
        for q in 0..6 {
            let (a, b) = (x0 + (x1 - x0) * q as f64 / 6.0, x0 + (x1 - x0) * (q + 1) as f64 / 6.0);
            let m = if q % 2 == 0 { "Awning" } else { "Trim" };
            self.q(r, m, [a, w1, zb], [b, w1, zb], [b, w0, zt], [a, w0, zt]);
            self.flat(r, m, a, b, w1, zb - 0.28, zb);
            if !self.m.near() { continue }
            self.q(r, m, [b, w1, zb - 0.04], [a, w1, zb - 0.04], [a, w0, zt - 0.04], [b, w0, zt - 0.04]);
            self.rear(r, m, a, b, w1 - 0.02, zb - 0.28, zb);
        }
    }
    fn fill(&mut self, r: &Run, q: usize, kind: Fill) {
        let c = (q as f64 + 0.5) * 2.0 * r.b;
        if kind == Fill::Grand { return self.grand(r, c) }
        let gi = self.base().gi;
        self.glass(r, if kind == Fill::Shop { "Lobby" } else { "Glass" }, -BG, 0.0, self.zb - 0.6, c - gi - 0.3, c + gi + 0.3);
        match kind {
            Fill::Shop => self.shop(r, c, q),
            Fill::Service => {
                self.bar(r, "Bronze", [c - gi, c + gi], [-BG, -BD + 0.1], [3.5, 4.0], "");
                self.window(r, c, 4.0);
                for t in 0..7 { let z = FLR + t as f64 * 0.5; self.bar(r, "Sign", [c - gi * 0.62, c + gi * 0.62], [-BG, -BD - 0.02 + 0.05 * (t % 2) as f64], [z, z + 0.5], "e") }
                for s in [-1.0, 1.0] { let u = c + s * gi * 0.81; self.bar(r, "Stone", [u - gi * 0.19, u + gi * 0.19], [-BG, -BD + 0.12], [0.0, 3.5], "") }
            }
            _ => { self.window(r, c, 0.9); self.trough(r, [c - gi + 0.02, c + gi - 0.02], [-0.95, -0.12], 0.62, 0.55, 0.95) }
        }
    }
    /// The street from afar: a wall with dark openings, the awnings, the moulding. What stands in the openings is still
    /// worked out, for the doors, the boards and the run of chance, and then dropped.
    fn ground_far(&mut self) {
        // on a low building the street is half of what one sees: there the openings stay real ones
        if self.floors < if self.gr == 3 { 25.0 } else { 9.5 } { return self.ground() }
        let was = (self.m.polys.len(), self.m.pts.len(), self.m.uv.len());
        self.m.l = 1;
        self.ground();
        self.m.l = 2;
        self.m.polys.truncate(was.0);
        self.m.pts.truncate(was.1);
        self.m.uv.truncate(was.2);
        let Base { gr, gi, sp, .. } = self.base();
        for r in self.ring(&self.all()) {
            let (st, zb) = (r.o[1] < -0.5 || r.o[0] > 0.5, self.zb);
            self.flat(&r, "Stone", r.u0(BW), r.u1(BW), BW, 0.0, zb);
            for q in 0..r.k / 2 {
                let c = (q as f64 + 0.5) * 2.0 * r.b;
                let port = st && self.gr == 1 && q == (r.k / 2 - 1) / 2;
                if port { self.voids(&r, "Trim", c, gr + 0.62, 0.0, sp, BW + 0.10) }
                let foot = match (st, self.gr) { (true, 1) if port => 4.4, (true, 2) => 4.5, (true, 3) => zb * 0.28, (true, 1) => 1.6, _ => 2.0 };
                // the floor of the walk shows under its arches
                if st && self.gr == 3 { self.flat(&r, "Pave", c - gr + 0.3, c + gr - 0.3, BW + 0.11, 0.1, foot + 0.05) }
                let e = if port { 0.0 } else if r.d[1].abs() > 0.5 { -0.45 } else { 0.45 };
                self.voids(&r, "VoidG", c + e, if port { gr - 0.9 } else if st { self.dark(gr, 0.45) } else { self.dark(gr, 0.6) }, foot, sp, BW + 0.22);
                if st && self.gr == 2 {
                    let (a, b, w, z) = (c - gi, c + gi, BW + 0.95, 2.95);
                    self.q(&r, "Awning2", [a, w, z], [b, w, z], [b, BW + 0.23, 3.9], [a, BW + 0.23, 3.9]);
                    self.flat(&r, "Awning2", a, b, w, z - 0.28, z);
                }
            }
            self.band(&r, "Trim", [0.0, 0.36], [zb - 0.85, zb - 0.01], true, false);
        }
    }
    fn ground(&mut self) {
        let sg = self.m.pick(12, 6, 4);
        let Base { gr, gi, sp, .. } = self.base();
        let (zb, w) = (self.zb, BW);
        let mut base = self.ring(&self.all());
        base.sort_by_key(|r| if r.o[1] < -0.5 { 0 } else if r.o[0] > 0.5 { 1 } else if r.o[1] > 0.5 { 2 } else { 3 });
        let arc = self.gr == 3;
        for (side, r) in base.iter().enumerate() {
            let (n, st) = (r.k / 2, side < 2);
            let cs: Vec<f64> = (0..n).map(|q| (q as f64 + 0.5) * 2.0 * r.b).collect();
            let kinds: Vec<Fill> = (0..n).map(|q| match (st, self.gr) {
                (true, 3) => Fill::Arcade,
                (true, 2) => Fill::Shop,
                (true, _) => if q == (n - 1) / 2 { Fill::Grand } else { Fill::Window },
                _ => if side == 2 && q == n - 1 { Fill::Service } else { Fill::Window },
            }).collect();
            // the wall is drawn once with all its openings: windows have a low wall, the others go down to the pavement
            for i in 0..=n { let (a, b) = (if i > 0 { cs[i - 1] + gr } else { r.u0(w) }, cs.get(i).map_or(r.u1(w), |c| c - gr)); self.flat(r, "Stone", a, b, w, 0.0, zb) }
            for (&c, &k) in cs.iter().zip(&kinds) {
                let s0 = if k == Fill::Window { 0.5 } else { 0.0 };
                let (p, q) = (curve(c, gr, s0, sp, sg), curve(c, gi, if s0 > 0.0 { s0 + 0.4 } else { 0.0 }, sp, sg));
                self.head(r, "Stone", &p, zb, &|_| BW);
                if k != Fill::Grand { for i in 0..p.len() - 1 { let (a, b, e, f) = (p[i], p[i + 1], q[i], q[i + 1]); self.q(r, "Reveal", [a[0], w, a[1]], [e[0], -BD, e[1]], [f[0], -BD, f[1]], [b[0], w, b[1]]) } }
                if s0 > 0.0 {
                    self.q(r, "Trim", [c - gr, w, s0], [c + gr, w, s0], [c + gi, -BD, s0 + 0.4], [c - gi, -BD, s0 + 0.4]);
                    self.bar(r, "Plinth", [c - gr - 0.05, c + gr + 0.05], [w - 0.1, w + 0.07], [0.0, s0 + 0.04], "b");
                }
            }
            for q in 1..n { self.pier(r, cs[q - 1] + gr, cs[q] - gr, [kinds[q - 1] == Fill::Grand, kinds[q] == Fill::Grand]) }
            for (q, k) in kinds.iter().enumerate() { if *k != Fill::Arcade { self.fill(r, q, *k) } }
            if st && self.gr != 1 { for q in 1..n { self.lantern(r, q as f64 * 2.0 * r.b, BW + 0.45, 3.0) } }
            // the moulding over the arches and the ledge that starts the shaft
            self.band(r, "Trim", [-0.05, 0.42], [zb - 0.55, zb - 0.01], true, false);
            self.band(r, "Trim", [-0.05, 0.24], [zb - 0.95, zb - 0.55], true, false);
        }
        for i in 0..4 { let (r, q) = (base[i], base[(i + 1) % 4]); self.cpier(&r, &q, [false, self.gr == 1 && (i + 1) % 4 < 2 && q.k == 4]) }
        if arc { self.arcade(&base[..2]) }
    }
    /// A covered walk behind the arches of both streets, vaulted, with a lit glass wall behind.
    fn arcade(&mut self, street: &[Run]) {
        let sg = self.m.pick(12, 6, 4);
        let Base { gi, sp, .. } = self.base();
        let (zb, x, y, px, py) = (self.zb, self.x, self.y, self.px, self.py);
        for r in street {
            if self.m.l == 2 { break }
            let cs: Vec<f64> = (0..r.k / 2).rev().map(|q| r.l - (q as f64 + 0.5) * 2.0 * r.b).collect();
            self.archwall(&r.back(), 0.0, zb - 0.3, &cs, Arch { r: gi, ri: gi, sill: 0.0, silli: 0.0, spring: sp, ds: 0.0 }, (BD, BD), -BD, sg, None, false);
        }
        let (x1, x0, y0, y1) = (x - BD, x - BD - WK, -y + BD, -y + BD + WK);
        let cx: Vec<f64> = (0..self.nx / 2).map(|q| -x + (q as f64 + 0.5) * 2.0 * px).collect();
        let cy: Vec<f64> = (0..self.ny / 2).map(|q| -y + (q as f64 + 0.5) * 2.0 * py).collect();
        let hump = |t: f64, c: f64, r: f64, h: f64| if (t - c).abs() < r { h * (1.0 - ((t - c) / r).powi(2)).max(0.0).sqrt() } else { 0.0 };
        let top = |t: f64, cs: &[f64], mid: f64| cs.iter().map(|c| hump(t, *c, gi, gi)).fold(hump(t, mid, WK / 2.0, gi * 0.93), f64::max);
        let h = |a: f64, b: f64| sp + top(a, &cx, (x0 + x1) / 2.0).max(top(b, &cy, (y0 + y1) / 2.0));
        let grid = |cs: &[f64], mid: f64, lo: f64, hi: f64, seg: usize| {
            let r3 = |v: f64| round_even(v * 1000.0) / 1000.0;
            let mut g = vec![r3(lo), r3(hi)];
            g.extend((0..=6).map(|q| r3(mid - WK / 2.0 * (PI * q as f64 / 6.0).cos())));
            for c in cs { g.extend((0..=seg).map(|q| r3(c - gi * (PI * q as f64 / seg as f64).cos()))) }
            g.retain(|v| lo - 1e-6 <= *v && *v <= hi + 1e-6);
            g.sort_by(|a, b| a.partial_cmp(b).unwrap());
            g.dedup();
            let (last, mut o) = (g[g.len() - 1], vec![g[0]]);
            for v in &g[1..] { if v - o[o.len() - 1] > 0.06 || *v == last { o.push(*v) } }
            o
        };
        let (xw, yn) = (-x + BG + 0.2, y - BG - 0.2);
        let (mut g_x, g_y) = (grid(&cx, (x0 + x1) / 2.0, xw, x1, sg), grid(&cy, (y0 + y1) / 2.0, y0, yn, sg));
        if self.m.l == 2 { g_x.clear() } // (nobody sees the vaults from up there)
        for a in g_x.windows(2) { for c in g_y.windows(2) {
            let (a, b, c, d) = (a[0], a[1], c[0], c[1]);
            if (c + d) / 2.0 < y1 || (a + b) / 2.0 > x0 { self.m.quad("Trim", [a, d, h(a, d)], [b, d, h(b, d)], [b, c, h(b, c)], [a, c, h(a, c)]) }
        } }
        // the lit glass wall behind the walk, its piers, doors and lamps
        let (is, ie) = (Run::new([xw, y1], [1.0, 0.0], [0.0, -1.0], x0 - xw, 1, 0.0, 0.0), Run::new([x0, y1], [0.0, 1.0], [1.0, 0.0], yn - y1, 1, 0.0, 0.0));
        for (i, cs, b) in [(is, cx.iter().map(|c| c - xw).collect::<Vec<_>>(), 2.0 * px), (ie, cy.iter().map(|c| c - y1).collect(), 2.0 * py)] {
            self.glass(&i, "Lobby", 0.0, 0.0, zb - 0.4, i.u0(0.0), i.u1(0.0));
            let mid = (cs.len() as f64 - 1.0) / 2.0;
            for (n, c) in cs.iter().enumerate() {
                let (a, e) = ((c - b / 2.0).max(0.2), (i.l - 0.2).min(c + b / 2.0));
                if e - a < 1.6 { continue }
                let kind = if e - a > 3.6 && ((n as f64 - mid).abs() <= 0.5 || n % 2 == 0) { Front::Door } else if e - a > 3.0 { Front::Shop } else { Front::Pane };
                self.front(&i, a, e, kind, c + b / 2.0 > i.l - 0.2 - 1.6);
                for s in [-1.0, 1.0] {
                    if e - a < 4.4 { continue }
                    let u = (a + e) / 2.0 + s * (e - a) * 0.34;
                    if (n + (s > 0.0) as usize) % 2 == 1 { let p = i.p2(u, 0.95); self.table(p[0], p[1]) } else { self.trough(&i, [u - 0.75, u + 0.75], [0.35, 1.05], FLR, 0.5, 0.7) }
                }
            }
        }
        // both ends of the walk are glazed shopfronts too, with a lamp over the door
        for i in [Run::new([xw, y0 - 0.3], [0.0, 1.0], [1.0, 0.0], y1 - y0 + 0.3, 1, 0.0, 0.0), Run::new([x0, yn], [1.0, 0.0], [0.0, -1.0], x1 - x0 + 0.3, 1, 0.0, 0.0)] {
            self.glass(&i, "Lobby", 0.0, 0.0, zb - 0.4, i.u0(0.0), i.u1(0.0));
            self.front(&i, 0.2, i.l - 0.2, Front::End, true);
            self.door(&i, i.l / 2.0, 1.7, FLR, 2.75, 0.0, 0.215);
            self.bar(&i, "Trim", [0.4, i.l - 0.4], [0.0, 0.18], [4.4, 5.0], "");
            for s in [-1.0, 1.0] { let u = i.l / 2.0 + s * 0.95; self.bar(&i, "Glow", [u - 0.1, u + 0.1], [0.2, 0.42], [2.0, 2.7], ""); self.bar(&i, "Gold", [u - 0.13, u + 0.13], [0.2, 0.45], [2.7, 2.8], "") }
        }
        let lamps: Vec<V2> = cx.iter().map(|c| [*c, (y0 + y1) / 2.0]).chain(cy[1..].iter().map(|c| [(x0 + x1) / 2.0, *c])).collect();
        for [xx, yy] in lamps {
            if self.m.l == 2 { break }
            let z = (sp - 1.2).min(5.0);
            self.m.bx("Gold", xx - 0.03, yy - 0.03, z + 1.1, xx + 0.03, yy + 0.03, h(xx, yy), "b");
            self.lathe("Glow", xx, yy, z, &[[0.16, 0.0], [0.42, 0.25], [0.42, 0.8], [0.26, 1.0]], 8, true);
            self.lathe("Gold", xx, yy, z + 0.98, &[[0.32, 0.0], [0.1, 0.2]], 8, true);
            self.under("Gold", xx, yy, z, 0.16, 8);
        }
    }
    /// One glazed bay of the arcade between a and e: base, posts, sign board, door.
    fn front(&mut self, i: &Run, a: f64, e: f64, kind: Front, last: bool) {
        let (wd, mid, top) = (e - a, (a + e) / 2.0, self.base().sp + self.base().gi * 0.9);
        self.bar(i, "Plinth", [a, e], [0.0, 0.16], [0.0, 0.42], "be");
        for u in if last { vec![a, e] } else { vec![a] } { self.bar(i, "Trim", [u - 0.2, u + 0.2], [0.0, 0.22], [0.0, self.zb - 0.4], "bt") }
        self.bar(i, "Bronze", [a + 0.2, e - 0.2], [0.0, 0.16], [3.05, 3.25], "be");
        let (u, w, z) = ([a + 0.35, e - 0.35], [0.0, 0.26], [3.32, 3.98]);
        if kind == Front::Pane { self.bar(i, "Bronze", u, w, z, "e") } else { self.sign(i, u, w, z) }
        self.bar(i, "Bronze", [a + 0.2, e - 0.2], [0.0, 0.16], [4.05, 4.22], "be");
        self.bar(i, "Glow", [a + 0.5, e - 0.5], [0.0, 0.29], [3.25, 3.31], "e");
        for z in 2..self.bf { let z = z as f64 * FL; self.bar(i, "Bronze", [a + 0.2, e - 0.2], [0.0, 0.14], [z - 0.18, z + 0.18], "be") }
        let k = round_even(wd / 1.6).max(2.0);
        for q in 1..k as i32 { let u = a + wd * q as f64 / k; self.bar(i, "Bronze", [u - 0.05, u + 0.05], [0.0, 0.12], [if (u - mid).abs() < 1.1 && matches!(kind, Front::Door | Front::End) { 3.2 } else { 0.42 }, top], "bt") }
        if kind == Front::Door { self.bar(i, "Pave", [mid - 1.1, mid + 1.1], [0.0, 0.6], [0.0, FLR + 0.03], "b"); self.door(i, mid, 1.9, FLR, 2.75, 0.0, 0.215); self.door_at(i, mid, 0.3) }
    }
    fn table(&mut self, x: f64, y: f64) {
        if !self.m.near() { return }
        self.lathe("Gold", x, y, FLR, &[[0.24, 0.0], [0.05, 0.06], [0.05, 0.70]], 6, false);
        self.lathe("Trim", x, y, FLR + 0.70, &[[0.44, 0.0], [0.44, 0.06]], 8, true);
        self.under("Trim", x, y, FLR + 0.70, 0.44, 8);
        for s in [-1.0, 1.0] {
            let dx = s * 0.78;
            self.lathe("Awning", x + dx, y, FLR, &[[0.2, 0.0], [0.22, 0.46]], 6, true);
            self.m.bx("Awning", x + dx + s * 0.16 - 0.03, y - 0.2, FLR + 0.46, x + dx + s * 0.16 + 0.03, y + 0.2, FLR + 0.9, "b");
        }
    }
}
#[derive(Clone, Copy, PartialEq)]
enum Front { Door, Shop, Pane, End }

// ---------------------------------------------------------------------- on the roofs
impl B<'_> {
    /// A long arched glass vault.
    fn vault(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        let (lx, curb, seg) = (x1 - x0 >= y1 - y0, 0.55, self.m.pick(8, 6, 4));
        let (len, w, cx, cy) = ((x1 - x0).max(y1 - y0), (x1 - x0).min(y1 - y0) / 2.0, (x0 + x1) / 2.0, (y0 + y1) / 2.0);
        let rise = w * 0.82;
        let p = |s: f64, t: f64, h: f64| if lx { [cx + s, cy + t, z + h] } else { [cx - t, cy + s, z + h] };
        self.m.bx("Trim", x0 - 0.18, y0 - 0.18, z, x1 + 0.18, y1 + 0.18, z + curb, "b");
        let a: Vec<V2> = (0..=seg).map(|q| { let t = PI * q as f64 / seg as f64; [w * t.cos(), curb + rise * t.sin()] }).collect();
        let l = len / 2.0;
        let n = round_even(len / 1.5).max(2.0) as usize;
        for e in a.windows(2) { self.m.quad_uv("Glass", p(-l, e[0][0], e[0][1]), p(-l, e[1][0], e[1][1]), p(l, e[1][0], e[1][1]), p(l, e[0][0], e[0][1]), PANE, [9.0, 99.0]) }
        for q in 0..=n {
            if self.m.l == 2 || self.m.l == 1 && q > 0 && q < n { continue }
            let s = -l + len * q as f64 / n as f64;
            let (t, o, m) = if q > 0 && q < n { (0.07, 1.05, "Bronze") } else { (0.13, 1.12, "Trim") };
            let up = |h: f64, k: f64| curb + (h - curb) * k;
            for e in a.windows(2) {
                let ([a, ha], [b, hb]) = (e[0], e[1]);
                self.m.quad(m, p(s - t, a * o, up(ha, o)), p(s - t, b * o, up(hb, o)), p(s + t, b * o, up(hb, o)), p(s + t, a * o, up(ha, o)));
                for sg in [-1.0, 1.0] {
                    let s = s + sg * t;
                    let k = [p(s, a * 0.97, up(ha, 0.97)), p(s, a * o, up(ha, o)), p(s, b * o, up(hb, o)), p(s, b * 0.97, up(hb, 0.97))];
                    if sg > 0.0 { self.m.quad(m, k[0], k[1], k[2], k[3]) } else { self.m.quad(m, k[3], k[2], k[1], k[0]) }
                }
            }
        }
        let h = curb + rise * 1.04;
        self.m.quad("Bronze", p(-l, 0.09, h), p(-l, -0.09, h), p(l, -0.09, h), p(l, 0.09, h));
        for sg in [-1.0, 1.0] {
            let mut e: Vec<V3> = a.iter().map(|q| p(sg * l, q[0], q[1])).collect();
            if sg < 0.0 { e.reverse() }
            self.m.poly_uv("Glass", &e, &vec![[0.2, 1.2]; e.len()], [9.0, 99.0]);
        }
    }
    /// The garden inside an open crown: a paved terrace that reaches the arches, a seat or a planted trough at each one, and
    /// a long arched glass vault.
    fn crown(&mut self, rc: Rc, lev: usize) {
        let z = self.zr(lev) + 0.02;
        let (x0, y0, x1, y1) = (self.gx(rc.0), self.gy(rc.1), self.gx(rc.2), self.gy(rc.3));
        let (wx, wy) = (x1 - x0, y1 - y0);
        for r in self.ring(&cells(rc)) {
            for q in 0..r.k {
                if !((q > 0 && q < r.k - 1) || r.k < 3) { continue }
                let (u, b) = ((q as f64 + 0.5) * r.b, r.b);
                if q % 2 == 0 { self.trough(&r, [u - b * 0.33, u + b * 0.33], [-1.75, -0.95], z, 0.5, 0.8); continue }
                self.bar(&r, "Trough", [u - b * 0.28, u + b * 0.28], [-1.5, -0.95], [z + 0.12, z + 0.5], "");
                if self.m.near() { self.rear(&r, "Trough", u - b * 0.28, u + b * 0.28, -1.5, z + 0.12, z + 0.5) }
            }
        }
        if wx.min(wy) > 9.0 { // a tree in a square trough at each corner
            for (a, b) in [(x0 + 2.5, y0 + 2.5), (x1 - 2.5, y0 + 2.5), (x1 - 2.5, y1 - 2.5), (x0 + 2.5, y1 - 2.5)] { self.bed([a - 0.75, b - 0.75, a + 0.75, b + 0.75], z, 0.55, 0.2, 0.0); self.tree(a, b, z + 0.6, 1.0) }
        }
        let (s, along) = (wx.min(wy), wx >= wy);
        let (w, l) = ((s - 7.0).min((s * 0.38).max(4.4)), (wx.max(wy) - 8.4).min(wx.max(wy) * 0.66));
        let (cx, cy) = ((x0 + x1) / 2.0, (y0 + y1) / 2.0);
        if w > 1.8 && l > w {
            let (a, b) = if along { (l / 2.0, w / 2.0) } else { (w / 2.0, l / 2.0) };
            self.vault(cx - a, cy - b, cx + a, cy + b, z);
            let fr = (s - w) / 2.0 - 1.75 - 0.62;
            if fr > 1.9 { // low planted beds either side of the vault, cut by paths
                let (n, t) = (round_even(l / 5.0).max(2.0), (fr - 1.3).min(1.5));
                for sg in [-1.0, 1.0] { for q in 0..n as i32 {
                    let (m0, m1) = (-l / 2.0 + l * q as f64 / n + 0.45, -l / 2.0 + l * (q + 1) as f64 / n - 0.45);
                    let (a, b) = (sg * (w / 2.0 + 0.85), sg * (w / 2.0 + 0.85 + t));
                    let (o0, o1) = (a.min(b), a.max(b));
                    self.bed(if along { [cx + m0, cy + o0, cx + m1, cy + o1] } else { [cx + o0, cy + m0, cx + o1, cy + m1] }, z, 0.4, 0.2, 1.3);
                    if fr > 4.6 { // a wide crown has a row of trees as well
                        let (s, o) = ((m0 + m1) / 2.0, sg * (w / 2.0 + 0.85 + t + (fr - t - 0.85) / 2.0 + 0.2));
                        let (a, b) = if along { (cx + s, cy + o) } else { (cx + o, cy + s) };
                        self.bed([a - 0.75, b - 0.75, a + 0.75, b + 0.75], z, 0.45, 0.15, 0.0);
                        self.tree(a, b, z + 0.5, 0.95);
                    }
                } }
            }
        } else if s > 9.0 { let (a, b) = ((wx * 0.18).min(1.6), (wy * 0.18).min(1.6)); self.bed([cx - a, cy - b, cx + a, cy + b], z, 0.5, 0.3, 1.1) }
        else if s > 4.2 { // a small one is a garden room: one long bed down the middle with a tree or two
            let (a, b) = (if along { wx / 2.0 - 2.4 } else { 0.8 }.max(0.8), if along { 0.8 } else { wy / 2.0 - 2.4 }.max(0.8));
            self.bed([cx - a, cy - b, cx + a, cy + b], z, 0.5, 0.25, 0.0);
            let n = if a.max(b) > 2.4 { 2 } else { 1 };
            for q in 0..n { let t = (q as f64 + 0.5) / n as f64 * 2.0 - 1.0; self.tree(cx + if along { t * a } else { 0.0 }, cy + if along { 0.0 } else { t * b }, z + 0.6, 0.95) }
        }
    }
    /// The stair pavilion on the free roof: arched like the wall, a low barrel vault over it. It stands over the lift house of
    /// whichever rooftop the player picks.
    fn pavilion(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        let (h, w, cx, rise, sg) = (3.50, (x1 - x0) / 2.0, (x0 + x1) / 2.0, 0.72, self.m.pick(8, 6, 4));
        for e in edges(&rect(x0, y0, x1, y1)) {
            let (long, l) = (e.d[1].abs() > 0.5, e.l);
            let k = if long { round_even(l / 2.5).max(2.0) as usize } else { 1 };
            let r = Run::new(e.a, e.d, e.o, l, k, 1.0, 1.0);
            let (ra, sgm) = if long { ((r.b / 2.0 - 0.36).min(0.92), 8) } else { ((w - 0.5).min(1.6), 12) };
            let (ri, sp, g) = (ra - 0.10, h - 0.42 - ra, -0.26);
            let cs = self.centres(k, r.b, false);
            if self.m.l == 2 {
                self.flat(&r, "Stone", 0.0, l, 0.0, z, z + h);
                self.lid(&r, [-0.3, 0.22], [z + h, z + h + 0.24]);
                for c in cs { self.void(&r, c, ra, z + 0.1, z + sp, 0.10) }
                continue;
            }
            let sgm = self.m.pick(sgm, 6, 4);
            self.glass(&r, "Glass", g, z, z + h, 0.27, l - 0.27);
            self.archwall(&r, z, z + h, &cs, Arch { r: ra, ri, sill: z, silli: z, spring: z + sp, ds: 0.0 }, (0.0, 0.0), 0.18, sgm, Some(77), false);
            self.band(&r, "Plinth", [-0.05, 0.07], [z, z + 0.3], true, false);
            for c in cs {
                if self.m.near() { self.hoop(&r, "Bronze", c, ri, z, z + sp, [g, -0.17], 0.1, sgm, false) }
                for x in if long { vec![0.0] } else { vec![-ra * 0.52, 0.0, ra * 0.52] } { self.bar(&r, "Bronze", [c + x - 0.05, c + x + 0.05], [g, -0.19], [z, spanz(ri - 0.05, x, z + sp)], "bt") }
                self.bar(&r, "Bronze", [c - ri + 0.05, c + ri - 0.05], [g, -0.16], [z + 2.15, z + 2.33], "be");
            }
            self.band(&r, "Trim", [-0.3, 0.22], [z + h, z + h + 0.24], true, false);
        }
        let a: Vec<V2> = (0..=sg).map(|q| { let t = PI * q as f64 / sg as f64; [cx - (w + 0.02) * t.cos(), z + h + 0.22 + rise * t.sin()] }).collect();
        let (ya, yb) = (y0 + 0.1, y1 - 0.1);
        let n = round_even((yb - ya) / 1.5).max(3.0) as usize;
        for e in a.windows(2) { let ([a, ha], [b, hb]) = (e[0], e[1]); self.m.quad("Roof", [a, ya, ha], [b, ya, hb], [b, yb, hb], [a, yb, ha]) }
        for q in 0..=n {
            let end = q == 0 || q == n;
            if self.m.l == 2 || self.m.l == 1 && !end { continue }
            let (t, m) = if end { (0.16, "Trim") } else { (0.07, "Stone3") };
            let yy = ya + (yb - ya) * q as f64 / n as f64 + if q == 0 { 0.1 } else if q == n { -0.1 } else { 0.0 };
            for g in a.windows(2) {
                let ([a, ha], [b, hb], e) = (g[0], g[1], 0.09);
                self.m.quad(m, [a, yy - t, ha + e], [b, yy - t, hb + e], [b, yy + t, hb + e], [a, yy + t, ha + e]);
                self.m.quad(m, [a, yy - t, ha], [b, yy - t, hb], [b, yy - t, hb + e], [a, yy - t, ha + e]);
                self.m.quad(m, [b, yy + t, hb], [a, yy + t, ha], [a, yy + t, ha + e], [b, yy + t, hb + e]);
            }
        }
        let s: Vec<V3> = a.iter().rev().map(|q| [q[0], ya, q[1]]).collect();
        let t: Vec<V3> = a.iter().map(|q| [q[0], yb, q[1]]).collect();
        self.m.poly("Trim", &s);
        self.m.poly("Trim", &t);
        let (zz, cy) = (z + h + 0.22 + rise + 0.02, (ya + yb) / 2.0);
        self.m.bx("Trim", cx - 0.75, cy - 1.0, zz - 0.14, cx + 0.75, cy + 1.0, zz + 0.18, "b");
        self.m.quad_uv("Glass", [cx - 0.6, cy - 0.85, zz + 0.2], [cx + 0.6, cy - 0.85, zz + 0.2], [cx + 0.6, cy + 0.85, zz + 0.2], [cx - 0.6, cy + 0.85, zz + 0.2], [[0.2, 1.0], [1.4, 1.0], [1.4, 3.0], [0.2, 3.0]], [9.0, 99.0]);
    }
    /// One bed per terrace bay along its outer edge, a tree at the corners. `low`: a parapet stands there, not an arcade.
    fn plant(&mut self, s: &Set, z: f64, shut: &Set, low: bool) {
        for &(i, j) in s {
            let (cx, cy) = (self.gx(i) + self.px / 2.0, self.gy(j) + self.py / 2.0);
            let out: Vec<Cell> = [(0, -1), (1, 0), (0, 1), (-1, 0)].into_iter().filter(|(dx, dy)| { let n = (i + dx, j + dy); !s.contains(&n) && !shut.contains(&n) }).collect();
            if let Some(&(dx, dy)) = out.first() {
                let o = if low { 1.0 } else { 1.35 };
                let (w, l) = ((self.px * 0.36).min(1.25), (self.py * 0.36).min(1.35));
                if dy != 0 { let y = cy + dy as f64 * (self.py / 2.0 - o); self.bed([cx - w, y - 0.5, cx + w, y + 0.5], z, 0.5, 0.3, 1.25) }
                else { let x = cx + dx as f64 * (self.px / 2.0 - o); self.bed([x - 0.5, cy - l, x + 0.5, cy + l], z, 0.5, 0.3, 1.35) }
            }
            if out.len() > 1 { self.tree(cx, cy, z, 1.0) }
        }
    }
}

// ---------------------------------------------------------------------- the whole building
pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (n, sh) = (lot.floors as i32, lot.shape);
    let (x, y) = (lot.w / 2.0 - 0.65, lot.d / 2.0 - 0.65);
    // very tall and very large towers have larger bays and more tiers of three floors: arches keep in scale with the whole
    let big = ((n as f64 - 42.0) / 28.0).max((2.0 * (lot.w + lot.d) * n as f64 - 4500.0) / 4500.0).clamp(0.0, 1.0);
    let bays = |q: f64| (2 * round_even(2.0 * q / (7.6 + 2.8 * big)) as i32).max(4);
    let threes = |k: f64| k + (0.28 - k) * big;
    let (mut nx, mut ny) = (bays(x), bays(y));
    // two towers and a court need six bays; where those would be mere slits, two slabs slide past each other instead
    let slip = sh == 3 && nx.max(ny) < 6 && x.max(y) / 3.0 < 2.6;
    if sh == 3 && nx.max(ny) < 6 && !slip { if x > y { nx = 6 } else { ny = 6 } }
    let (px, py) = (2.0 * x / nx as f64, 2.0 * y / ny as f64);
    let ax = nx > ny; // the long side of the lot, along which the volumes are split; 0 = the end nearest the players' camera
    let (an, cn) = if ax { (nx, ny) } else { (ny, nx) };
    let rc = |a0: i32, c0: i32, a1: i32, c1: i32| if ax { (nx - a1, ny - c1, nx - a0, ny - c0) } else { (c0, a0, c1, a1) };
    // ---- tiers: how many floors each one has
    // the great arches of the street grow with the tower that stands on them
    let mut bf = match n { 0..=14 => 3, 15..=19 => if sh == 3 { 5 } else { 3 }, 20..=35 => if sh == 3 { 5 } else { 4 }, 36..=59 => if sh == 3 { 6 } else { 5 }, _ => 7 }.min(n);
    let mut f = n - bf;
    if f == 1 || (sh == 2 && f == 3) { bf += 1; f -= 1 }
    let (mut hr, mut steps, mut great, mut rb, mut rl, mut tall): (Vec<i32>, Vec<usize>, i32, usize, usize, bool) = (vec![], vec![], -1, 0, 0, false);
    let mut t: Vec<Rc> = vec![(0, 0, nx, ny)];
    let mut mids: Vec<usize> = vec![];
    // how tall the great tiers are: two bays wide, they must stay taller than wide
    let gt = if n >= 60 { 6 } else if n >= 46 { 5 } else { 4 };
    let parts = (n >= 40) as usize + (n >= 66) as usize;
    match sh {
        1 => {
            tall = f >= 8;
            let top: &[i32] = if n >= 60 { &[6, 3] } else if n >= 46 { &[5, 2] } else if f >= 18 { &[4, 2] } else if f >= 11 { &[3, 2] } else if tall { &[2] } else { &[] };
            hr = part(f - sum(top), threes(0.11));
            if n >= 24 { // the lower volume ends in a tier of great arches, which runs round the tower as well
                hr = part(f - sum(top) - gt, threes(0.11));
                let (mut z, mut at) = (0, vec![]);
                for (i, h) in hr.iter().enumerate() { at.push((((z + gt) as f64 - 0.56 * f as f64).abs(), i)); z += h }
                let p = at.iter().fold(at[0], |b, a| if a.0 < b.0 { *a } else { b }).1;
                hr.insert(p, gt);
                mids = vec![p];
                if n >= 60 { hr.insert(p / 2, gt); mids = vec![p / 2, p + 1] }
            }
            hr.extend(top);
            if top.len() == 2 { great = hr.len() as i32 - 2 }
        }
        2 => {
            for q in [(0, 1), (1, 0), (0, 1)] {
                let q = if ax { (q.1, q.0) } else { q };
                let l = t[t.len() - 1];
                let v = (l.0 + q.0, l.1 + q.1, l.2 - q.0, l.3 - q.1);
                if (v.2 - v.0).min(v.3 - v.1) < 2 || (v.2 - v.0) * (v.3 - v.1) < 8 { break }
                t.push(v);
            }
            const L: i32 = -2; // a tier of loggias, two floors tall
            for tail in [if n >= 60 { &[L, 3, 3, 3, L, 3, 3, 3, L, 6][..] } else if n >= 40 { &[L, 3, 3, L, 3, 3, L, 5][..] } else { &[L, 3, L, 3, L, 4][..] }, &[L, 3, L, 3, L, 4], &[L, 2, L, 2, L, 3], &[L, 3, L, 4], &[L, 2, L, L, 3], &[L, L, L, 3], &[L, 2, L, 3], &[L, L, 3], &[L, L, L], &[L, 4], &[L, 3], &[L, L], &[L]] {
                let lo = f - tail.iter().map(|v| v.abs()).sum::<i32>();
                if tail.iter().filter(|v| **v == L).count() > t.len() - 1 || !(lo as f64 >= (0.3 * f as f64).max(2.0) || (f == 2 && lo == 0)) { continue }
                (hr, mids) = staged(lo, threes(0.0), parts, gt);
                steps = tail.iter().enumerate().filter(|q| *q.1 == L).map(|q| hr.len() + q.0).collect();
                hr.extend(tail.iter().map(|v| v.abs()));
                if tail[tail.len() - 1] != L { great = hr.len() as i32 - 1 }
                break;
            }
        }
        _ => {
            let mut best: Option<(f64, i32, &[i32])> = None;
            for mid in [&[4][..], &[3], &[], &[3, 4], &[3, 3, 5], &[3, 3, 3, 5], &[3, 3, 3, 6], &[3, 3, 3, 3, 6]] {
                let lo = f - 4 - sum(mid);
                let off = ((bf + lo + 2) as f64 / n as f64 - 0.8).abs();
                if lo >= 2 && best.is_none_or(|b| off < b.0) { best = Some((off, lo, mid)) }
            }
            if let Some((_, lo, mid)) = best {
                tall = true;
                (hr, mids) = staged(lo, threes(0.11), parts, gt);
                rb = hr.len();
                hr.push(2); hr.extend(mid); hr.push(2);
            } else { hr = part(f, 0.11); rb = hr.len().saturating_sub(1) }
        }
    }
    let rw = hr.len();
    let mut cum = vec![0];
    for h in &hr { cum.push(cum[cum.len() - 1] + h) }
    let none = vec![Set::new(); rw];
    let mut b = B {
        m, rnd: Rand::new(3), info: Info { pave: FLR, ..Info::default() }, floors: n as f64, gr: lot.ground,
        x, y, nx, ny, px, py, pm: px.min(py), ax, bf, zb: bf as f64 * FL, hr, cum, c: none.clone(), o: none.clone(), open: none, great, mids, seg: 8, many: false, few: false,
    };
    b.m.soft.push("Leaf".into());
    let windows = b.hr.len() as f64 * 2.0 * (nx + ny) as f64;
    b.many = windows > 400.0;
    b.few = windows > 240.0;
    if windows > 430.0 { b.seg = 6 }
    let all = b.all();
    // ---- shapes
    let (mut low, mut crowns, mut bridges): (Low, Vec<(Rc, usize)>, Vec<usize>) = (vec![], vec![], vec![]);
    let (tray, lev, inset): (Rc, usize, f64);
    let mut gap = None;
    match sh {
        1 => {
            let (lk, mut j1) = if an >= 6 { (1, an / 2 - 1) } else { (0, 2) };
            if (an - j1 - lk) % 2 == 1 && an >= 10 { j1 -= 1 }
            let (h_, l_) = (rc(j1 + lk, 0, an, cn), rc(0, 0, j1, cn - 1));
            let hi = cells(h_);
            let mut both = &hi | &cells(l_);
            if lk > 0 { both.extend(cells(rc(j1, 1, j1 + lk, (cn - 2).max(2)))) }
            if rw > 1 {
                let off = |i: usize| (b.cum[i] as f64 - 0.58 * f as f64).abs();
                rl = 1;
                for i in 1..if tall { rw - 1 } else { rw } { if off(i) < off(rl) { rl = i } }
                if let Some(p) = b.mids.last() { rl = p + 1 }
            }
            for i in 0..rw {
                if tall && i == rw - 1 { b.o[i] = hi.clone(); b.open[i] = hi.clone(); crowns.push((h_, i)) }
                else { b.c[i] = if i < rl { both.clone() } else { hi.clone() } }
            }
            if !tall { low.push((rw, hi, 3.0)); crowns.push((h_, rw)) }
            (tray, lev, inset) = (l_, rl, 0.52);
        }
        2 => {
            for i in 0..rw {
                let k = steps.iter().filter(|s| i >= **s).count();
                b.c[i] = cells(t[k]);
                if steps.contains(&i) && !(rw == 1 && f == 2) { b.o[i] = &cells(t[k - 1]) - &cells(t[k]) }
            }
            let top = t[steps.len()];
            // (a low house has no stair pavilion to hide on a small roof, and would vanish under a tall crown)
            low.push((rw, cells(top), if n < 9 && lot.w.min(lot.d) < 20.0 { 3.4 } else { 5.35 }));
            (tray, lev, inset) = (top, rw, 0.90);
        }
        _ => {
            let k = (an - 2) / 2; // on opposite corners, so the players' camera looks straight between them
            let (br, ar) = if slip { (rc(0, 0, 2, cn - 1), rc(2, 1, an, cn)) } else { (rc(0, 0, k, cn / 2 + 1), rc(k + 2, cn / 2, an, cn)) };
            let (sa, sb) = (cells(ar), cells(br));
            if !slip { gap = Some(k) }
            for i in 0..rw {
                if tall && i == rw - 1 { b.o[i].extend(&sa); b.open[i].extend(&sa); crowns.push((ar, i)) } else { b.c[i].extend(&sa) }
                if i < rb { b.c[i].extend(&sb) } else if i == rb && tall { b.o[i].extend(&sb); b.open[i].extend(&sb) }
            }
            if !tall { low.push((rw, sa, 3.0)); crowns.push((ar, rw)); low.push((rb, sb, if lot.w.min(lot.d) < 20.0 { 3.0 } else { 5.35 })) }
            if let Some(q) = (1..rb).rfind(|i| b.hr[*i] == 2 && !slip) {
                bridges.push(q);
                if q >= 4 { bridges.push(q - 3) }
                for q in &bridges { b.c[*q].extend(cells(rc(k, cn / 2, k + 2, cn / 2 + 1))) }
            }
            (tray, lev, inset) = (br, rb, 0.90);
        }
    }
    let lows = |i: usize| -> Set { low.iter().filter(|l| l.0 == i).flat_map(|l| l.1.iter().copied()).collect() };
    // ---- shaft, loggias, string courses
    let heft = 1.0 + 0.7 * big; // the courses grow with the tower they part
    let belt = if b.m.mid() && sh == 1 && tall && rw - 1 > rl + 1 && rl as i32 != b.great { rl as i32 } else { -1 };
    let mut groups: Vec<(Set, usize, usize)> = vec![];
    for i in 0..rw {
        let (c, o, open) = (b.c[i].clone(), b.o[i].clone(), b.open[i].clone());
        for r in b.ring(&c) { if i as i32 == belt { b.loggiarow(&r, i) } else if i as i32 == b.great || b.mids.contains(&i) { b.greatwall(&r, i) } else { b.shaftwall(&r, i) } }
        let z = b.zr(i);
        if i as i32 == belt { groups.push((Set::new(), i, i + 1)); b.floors(&c, z + 0.02, false) }
        else if groups.last().is_some_and(|g| g.0 == c) { let g = groups.len() - 1; groups[g].2 = i + 1 }
        else { groups.push((c.clone(), i, i + 1)) }
        let co = &c | &o;
        for mut r in b.runs(&co, |a, _| o.contains(&a)) {
            if !r.lab { continue }
            let ends = [(r.s0 == 0.0, 0.0), (r.s1 == 0.0, r.l)];
            if ends[0].0 { r.s0 = -1.0; r.t0 = 0.01 } // an end that meets a closed wall follows its lean
            if ends[1].0 { r.s1 = -1.0; r.t1 = 0.01 }
            let (ra, h) = (b.ro_open() + 0.03, b.rh(i));
            let cs = b.centres(r.k, r.b, b.shift(i) && open.is_empty()); // (a crown opens right beside its corners)
            b.screen(&r, z, h, &cs, ra, ra - 0.24, h - 0.75 - ra, 0.62, (EO, 0.0), if open.is_empty() { 2 } else { 1 }, i as i64);
            for (on, u) in ends { if b.m.l == 2 { break } // the loggia ends on a pier that laps the closed wall
                if !on { continue }
                let t = z + h + 1.02;
                b.bar(&r, "Stone", [u - 0.44, u + 0.44], [-0.72, EO + 0.12], [z, t], "bt");
                b.rear(&r, "Stone", u - 0.44, u + 0.44, -0.72, z, t);
                b.bar(&r, "Trim", [u - 0.54, u + 0.54], [-0.82, EO + 0.24], [t, t + 0.28], "");
                b.rear(&r, "Trim", u - 0.54, u + 0.54, -0.82, t, t + 0.28);
            }
        }
        // one level coping over a loggia tier, one deep course where the arches change size
        if sh == 2 && !o.is_empty() { let z = b.zr(i + 1); for r in b.ring(&co) { if b.m.l == 2 { break } b.band(&r, "Trim", [0.0, 0.42], [z - 0.40, z - 0.02], true, false) } }
        else if i > 0 && (i as i32 != belt || b.mids.contains(&(i - 1))) && !b.c[i - 1].is_disjoint(&co) && (b.hr[i] > b.hr[i - 1] || i as i32 == b.great || !open.is_empty() || b.mids.contains(&i) || b.mids.contains(&(i - 1))) && b.o[i - 1].is_subset(&b.open[i - 1]) {
            for r in if open.is_empty() { b.ring(&co) } else { b.runs(&open, |_, n| c.contains(&n)) } {
                if r.lab { continue }
                if b.m.l == 2 { b.band(&r, "Trim", [0.1, 0.42 * heft], [z - 0.62 * heft, z + 0.03], true, false); continue }
                b.band(&r, "Trim", [0.0, 0.40 * heft], [z - 0.62 * heft, z - 0.34 * heft], true, false); b.band(&r, "Trim", [0.0, 0.56 * heft], [z - 0.34 * heft, z + 0.03], true, false) }
        }
    }
    for (s, i0, i1) in groups {
        for r in b.ring(&s) {
            if b.m.l == 2 { let (z0, z1, w) = (b.zr(i0), b.zr(i1), EO / 2.0); b.flat(&r, "Stone", r.u0(w), r.u1(w), w, z0, z1); continue }
            let g = -(GD + if i0 as i32 == b.great { 0.1 } else { 0.0 });
            let (z0, z1) = (b.zr(i0), b.zr(i1));
            // (in sheets of a dozen metres: `look` sorts one sheet as tall as the tower wrongly)
            let (u0, u1) = (r.u0(g), r.u1(g));
            let cut = |l: f64| if b.m.l == 2 { 1 } else { (l / 13.0).ceil().max(1.0) as usize };
            let (nu, nz) = (cut(u1 - u0), cut(z1 - z0));
            let (du, dz) = ((u1 - u0) / nu as f64, (z1 - z0) / nz as f64);
            for j in 0..nz { for i in 0..nu { b.glass(&r, "Glass", g, z0 + j as f64 * dz, z0 + (j + 1) as f64 * dz, u0 + i as f64 * du, u0 + (i + 1) as f64 * du) } }
            // two openings beside a corner would look into each other: a mitred jamb parts them
            if r.s1 > 0.0 {
                let (u, v, w) = (r.u1(-0.55), r.u1(g), -0.55);
                b.q(&r, "Reveal", [v, g, z0], [u, w, z0], [u, w, z1], [v, g, z1]);
                b.q(&r, "Reveal", [u, w, z0], [v, g, z0], [v, g, z1], [u, w, z1]);
            }
        }
    }
    if let Some(k) = gap { for q in bridges { b.bridge(&cells(rc(k, cn / 2, k + 2, cn / 2 + 1)), q) } }
    // ---- roofs and terraces, their arcades and parapets
    let free = |b: &B, i: usize| -> Set { // the open floor at level i, without the closed bays
        let below = if i == 0 { all.clone() } else { &(&b.c[i - 1] | &b.o[i - 1]) - &b.open[i - 1] };
        if i < rw { &below - &b.c[i] } else { below }
    };
    for i in 0..=rw {
        let (mut f, z) = (free(&b, i), b.zr(i));
        let mut now = lows(i);
        if i < rw { now.extend(&b.c[i] | &b.o[i]) }
        if i > 0 && sh == 2 && !b.o[i - 1].is_empty() { let s = b.o[i - 1].clone(); b.floors(&s, z + 0.02, true); f = &f - &s }
        b.floors(&f, z + 0.02, false);
        for (_, c, h) in low.iter().filter(|l| l.0 == i) {
            let shut = if i < rw { b.c[i].clone() } else { Set::new() };
            for r in b.runs(c, |_, n| shut.contains(&n)) {
                if r.lab { continue }
                let ra = (b.ro_open() + 0.03).min(h - 1.5);
                b.band(&r, "Trim", [0.0, 0.34], [z - 0.45, z + 0.07], true, false);
                let cs = b.centres(r.k, r.b, false);
                b.screen(&r, z + 0.02, *h, &cs, ra, ra - 0.2, h - 0.5 - ra, 0.6, (0.12, 0.12), 1, i as i64 + 40);
            }
        }
        b.parapet(&(&f - &now), z, &now);
    }
    if b.m.l == 2 { b.ground_far() } else { b.ground() }
    for (r, l) in crowns { b.crown(r, l) }
    // ---- planting on the steps
    let hid = cells(tray);
    for i in 0..=rw {
        let z = b.zr(i) + 0.02;
        let mut up = lows(i);
        if i < rw {
            let (s, c) = (&b.o[i] - &b.open[i], b.c[i].clone());
            if !s.is_empty() { b.plant(&s, z, &c, false) }
            up.extend(&b.c[i] | &b.o[i]);
        }
        let mut s = &free(&b, i) - &up;
        if i == lev { s = &s - &hid }
        if i > 0 || sh != 1 { b.plant(&s, z, &up, true) }
        else {
            for (q, (i, j)) in s.into_iter().enumerate() {
                let (cx, cy, e) = (b.gx(i) + px / 2.0, b.gy(j) + py / 2.0, (b.pm * 0.33).min(1.2));
                b.bed([cx - e, cy - e, cx + e, cy + e], z, 0.5, 0.3, if q % 2 == 1 { 1.1 } else { 0.0 });
                if q % 2 == 0 { b.tree(cx, cy, z + 0.58, 1.05) }
            }
        }
    }
    if gap.is_some() { b.court(&(&free(&b, 0) - &(&lows(0) | &if rw > 0 { &b.c[0] | &b.o[0] } else { Set::new() }))) }
    // ---- pavement, the free roof, facts
    b.m.prism("Pave", &rect(-lot.w / 2.0, -lot.d / 2.0, lot.w / 2.0, lot.d / 2.0), 0.0, FLR, Some("Pave"), None);
    let t = Tray { x0: b.gx(tray.0) + inset, y0: b.gy(tray.1) + inset, x1: b.gx(tray.2) - inset, y1: b.gy(tray.3) - inset, z: b.zr(lev) + 0.03 };
    let (tw, td) = (t.x1 - t.x0 - 0.6, t.y1 - t.y0 - 0.6); // as the rooftops see it (roofs.rs): the size of the lift house in the north west corner follows from these
    if tw.min(td) >= 3.4 {
        b.info.trays.push(t);
        if tw.min(td) >= 6.6 && tw * td >= 62.0 { b.pavilion(t.x0 - 0.10, t.y1 - 0.90 - cl(td * 0.2, 2.6, 5.6), t.x0 + 0.90 + cl(tw * 0.28, 2.4, 4.6), t.y1 + 0.10, b.zr(lev) + 0.02) }
    } else { b.crown(tray, lev) } // too small for a rooftop: a planted terrace of its own
    let bays: usize = b.c.iter().zip(&b.hr).map(|(c, h)| c.len() * *h as usize).sum::<usize>() + all.len() * bf as usize;
    b.info.area = bays as f64 * px * py - if lot.ground == 3 { bf as f64 * (2.0 * x + 2.0 * y) * (BD + WK) } else { 0.0 };
    b.info
}
impl B<'_> {
    /// The great arch under a bridge between the two towers.
    fn bridge(&mut self, s: &Set, q: usize) {
        let held = self.c[q - 1].clone();
        for r in self.runs(s, |_, b| held.contains(&b)) {
            if r.lab { continue }
            let (t, ra, wd, sg) = (self.zr(q), r.l / 2.0 - 0.62, if self.ax { self.py } else { self.px } / 2.0, self.m.pick(14, 8, 4));
            let sp = t - 0.55 - ra * 0.80;
            let (zf, c) = (sp - 1.0, r.l / 2.0);
            let mut p = vec![[c - ra, zf]];
            p.extend((0..=sg).map(|n| { let a = PI * n as f64 / sg as f64; [c - ra * a.cos(), sp + 0.80 * ra * a.sin()] }));
            p.push([c + ra, zf]);
            self.flat(&r, "Stone", 0.0, c - ra, 0.0, zf, t);
            self.flat(&r, "Stone", c + ra, r.l, 0.0, zf, t);
            for i in 1..p.len() - 2 { let (a, b) = (p[i], p[i + 1]); self.q(&r, "Stone", [a[0], 0.0, a[1]], [b[0], 0.0, b[1]], [b[0], 0.0, t], [a[0], 0.0, t]) }
            for e in p.windows(2) { let (a, b) = (e[0], e[1]); self.q(&r, "Reveal", [a[0], 0.0, a[1]], [a[0], -wd, a[1]], [b[0], -wd, b[1]], [b[0], 0.0, b[1]]) }
            for (u, v) in [(0.0, c - ra), (c + ra, r.l)] {
                self.q(&r, "Stone", [u, -wd, zf], [v, -wd, zf], [v, 0.0, zf], [u, 0.0, zf]);
                self.bar(&r, "Trim", [u, v], [-wd, 0.12], [zf - 0.02, zf + 0.36], "be");
                self.q(&r, "Trim", [u, -wd, zf - 0.02], [v, -wd, zf - 0.02], [v, 0.12, zf - 0.02], [u, 0.12, zf - 0.02]);
            }
        }
    }
    /// The court between and beside the two towers: trees in square beds, lawns and seats.
    fn court(&mut self, f: &Set) {
        let z = self.zr(0) + 0.02;
        for &(i, j) in f {
            let near = |a: i32, b: i32| { let n = (i + a, j + b); f.contains(&n) || (n.0 >= 0 && n.0 < self.nx && n.1 >= 0 && n.1 < self.ny) };
            if !(near(0, -1) && near(1, 0) && near(0, 1) && near(-1, 0)) { continue }
            let (x, y, e, g) = (self.gx(i) + self.px / 2.0, self.gy(j) + self.py / 2.0, self.px * 0.33, self.py * 0.33);
            if (i + j) % 2 == 0 {
                self.bed([x - e, y - g, x + e, y + g], z, 0.5, 0.3, 0.0);
                self.tree(x, y, z + 0.6, 1.3);
                for s in [-1.0, 1.0] { self.bush(x + s * e * 0.6, y - s * g * 0.6, z + 0.65, 0.42, 0.8, 7) }
            } else {
                self.bed([x - e - 0.2, y - g - 0.2, x + e + 0.2, y + g + 0.2], z, 0.16, 0.06, 0.0);
                self.m.bx("Trough", x - e * 0.7, y - g - 0.75, z, x + e * 0.7, y - g - 0.32, z + 0.45, "b");
            }
        }
    }
}
