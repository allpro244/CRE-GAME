//! TALL ARCHES, after 130 William, New York (2022), and the arcaded lofts of the 1880s round it. One solid block of thick
//! masonry on the whole lot: great arches at the street, rows of tall arches over them, two or three to each great one,
//! and a dark arcade of small ones under the cornice. Strong piers between the great bays run from the street to the roof.
//!
//! A building is a stack of `Stage`s, each within the one below: its outline, its walls, its rows of arches. Shape 1 is one
//! stage; 2 steps back by half a great bay all round, once to three times; 3 is one stage with a rounded street corner and
//! a cupola over it. A long front has bays that stand forward at its ends and over the door (`breaks`): each ends in a great
//! arch. A wall is drawn in its own measures (`Run`): u along it, w out of it, z up. The one round a corner bends, and all
//! that is drawn on it bends with it.
//!
//! LEVELS. Middle: the same walls with fewer corners to an arch and no thin bronze. Far: a stage is one flat wall, and each
//! opening is one flat dark shape a hand's breadth before it (`void`), in the mean colour of glass, bronze and reveal.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
const PW: f64 = 0.16; // the strong piers stand this far out
const PH: f64 = 0.38; // and are twice this wide
const REC: f64 = 0.40; // a long front lies this far back between the bays that stand forward,
const EDGE: f64 = 0.35; // which have this much more stone at their sides
const BW: f64 = 0.10; // the street: how far out its wall is, how deep its arches and the glass in them
const BD: f64 = 1.1;
const BG: f64 = 1.25;
const FLR: f64 = 0.05;
const WK: f64 = 3.0; // clear depth of the arcade walk
const LOW: f64 = 0.42; // the wall on a cornice
const LOWER: f64 = 18.0; // what is under this is seen from the street
/// The measures of a single pane for the wall shader: no floor lines, no mullions of its own.
const PANE: [V2; 4] = [[0.2, 1.0], [0.2, 3.0], [1.4, 3.0], [1.4, 1.0]];

/// A wall seen from outside: its start, d along, o out, its length; s0, s1 +1 at an outer corner, -1 at an inner one, 0
/// where it runs on; r the radius it bends with, 0 if it is straight; the middles of its great bays and how wide they are;
/// `fore`: it stands forward of its neighbours.
#[derive(Clone)]
struct Run { a: V2, d: V2, o: V2, l: f64, s0: f64, s1: f64, r: f64, cs: Vec<f64>, p: f64, fore: bool }
impl Run {
    fn new(a: V2, d: V2, l: f64, s0: f64, s1: f64) -> Run { Run { a, d, o: [d[1], -d[0]], l, s0, s1, r: 0.0, cs: vec![], p: l, fore: false } }
    /// a bend of `n` great bays
    fn bend(a: V2, r: f64, l: f64, n: usize) -> Run { let p = l / n as f64; Run { r, cs: (0..n).map(|q| (q as f64 + 0.5) * p).collect(), p, ..Run::new(a, [1.0, 0.0], l, 0.0, 0.0) } }
    fn p(&self, u: f64, w: f64, z: f64) -> V3 {
        let (a, d, o, r) = (self.a, self.d, self.o, self.r);
        if r == 0.0 { return [a[0] + d[0] * u + o[0] * w, a[1] + d[1] * u + o[1] * w, z] }
        let (s, c) = (u / r).sin_cos();
        [a[0] - o[0] * r + (r + w) * (o[0] * c + d[0] * s), a[1] - o[1] * r + (r + w) * (o[1] * c + d[1] * s), z]
    }
    fn p2(&self, u: f64, w: f64) -> V2 { let p = self.p(u, w, 0.0); [p[0], p[1]] }
    /// which way it looks at u
    fn out(&self, u: f64) -> V2 { let (a, b) = (self.p2(u, 0.0), self.p2(u, 1.0)); [b[0] - a[0], b[1] - a[1]] }
    fn u0(&self, w: f64) -> f64 { -self.s0 * w }
    fn u1(&self, w: f64) -> f64 { self.l + self.s1 * w }
    /// the same wall seen from behind
    fn back(&self) -> Run {
        let o = self.out(self.l);
        Run { r: -self.r, cs: self.cs.iter().rev().map(|c| self.l - c).collect(), p: self.p, ..Run::new(self.p2(self.l, 0.0), [o[1], -o[0]], self.l, -self.s1, -self.s0) }
    }
    /// The middles of its openings, k to a great bay.
    fn at(&self, k: usize) -> Vec<f64> { self.cs.iter().flat_map(|c| (0..k).map(move |i| c + self.p * ((i as f64 + 0.5) / k as f64 - 0.5))).collect() }
    fn street(&self) -> bool { self.o[1] < -0.5 || self.o[0] > 0.5 }
}
/// An arched opening: up one side, round the head, down the other. A sill above the springing cuts the head short.
fn curve(c: f64, r: f64, sill: f64, spring: f64, seg: usize) -> Vec<V2> {
    let t0 = ((sill - spring) / r).clamp(0.0, 0.98).asin();
    let mut v = vec![[c - r * t0.cos(), sill]];
    v.extend((0..=seg).map(|i| { let t = t0 + (PI - 2.0 * t0) * i as f64 / seg as f64; [c - r * t.cos(), spring + r * t.sin()] }));
    v.push([c + r * t0.cos(), sill]);
    v
}
/// How high a round head stands x away from its middle.
fn spanz(r: f64, x: f64, sp: f64) -> f64 { sp + (r * r - x * x).max(0.0).sqrt() }

// ---------------------------------------------------------------------- the plan
/// How many great bays stand on a front w long and on one d long, so that both come out near `want` metres and near each
/// other. `round`: the corner between them is a quarter circle as long as one bay.
fn bays(w: f64, d: f64, want: f64, round: bool) -> (usize, usize) {
    let e = if round { 2.0 / PI } else { 0.0 };
    let mut best = (f64::MAX, 1, 1);
    for i in 1..=(w / 4.0) as usize + 1 { for j in 1..=(d / 4.0) as usize + 1 {
        let (p, q) = (w / (i as f64 + e), d / (j as f64 + e));
        // (an odd number has a bay in the middle, for the door)
        let odd = |n: usize, k: f64| if n > 2 && (n + round as usize) % 2 == 0 { k } else { 0.0 };
        let off = (p / want).ln().abs() + (q / want).ln().abs() + 1.5 * (p / q).ln().abs() + odd(i, 0.2) + odd(j, 0.08);
        if off < best.0 { best = (off, i, j) }
    } }
    (best.1, best.2)
}
/// Which of a front's n great bays stand forward: none on a short one; its ends; on a long one the middle as well, and more
/// between them, never more than six plain ones in a row.
fn breaks(n: usize) -> Vec<bool> {
    let mut v = vec![false; n];
    if n < 5 { return v }
    let (l, half) = ((n - 1) / 2, ((n - 1) / 2) as f64);
    let parts = if n < 7 { 0 } else { (half / 4.5).round().max(1.0) as usize };
    for i in 0..=parts { let q = if parts == 0 { l } else { (half * i as f64 / parts as f64).round() as usize }; v[l - q] = true; v[n - 1 - l + q] = true }
    v
}
/// One front from `a` along `d`: its outline with its great bays (`out`: which of them stand forward), its walls bay by bay
/// with the small steps between them, and from where to where it stands forward. `m`: the stone beside its corners.
fn front(a: V2, d: V2, l: f64, m: [f64; 2], s: [f64; 2], out: &[bool]) -> (Run, Vec<Run>, Vec<V2>) {
    let n = out.len();
    let broken = out.contains(&true);
    let mut r = Run::new(a, d, l, s[0], s[1]);
    // (beside a round corner, which stands forward itself, a front starts or ends with a narrow piece that does too)
    let (stub0, stub1) = (broken && !out[0], broken && !out[n - 1]);
    let turns = out.windows(2).filter(|w| w[0] != w[1]).count() + stub0 as usize + stub1 as usize;
    r.p = (l - m[0] - m[1] - EDGE * turns as f64) / n as f64;
    let mut u = m[0] + if stub0 { EDGE } else { 0.0 };
    let mut parts: Vec<(f64, f64, bool, Vec<f64>)> = vec![]; // from, to, forward, its bays
    if stub0 { parts.push((0.0, u, true, vec![])) }
    let (mut from, mut cs) = (u - if stub0 { 0.0 } else { m[0] }, vec![]);
    for i in 0..n {
        r.cs.push(u + r.p / 2.0);
        cs.push(u + r.p / 2.0);
        u += r.p;
        if i + 1 < n && out[i] == out[i + 1] { continue }
        let end = if i + 1 == n && !stub1 { l } else { u + if out[i] { EDGE } else { 0.0 } };
        parts.push((from, end, out[i], std::mem::take(&mut cs)));
        from = end;
        if i + 1 < n { u += EDGE }
    }
    if stub1 { parts.push((from, l, true, vec![])) }
    let (mut walls, mut fore, k) = (vec![], vec![], parts.len());
    for (i, (u0, u1, fwd, cs)) in parts.into_iter().enumerate() {
        let w = if broken && !fwd { -REC } else { 0.0 };
        let turn = if fwd { 1.0 } else { -1.0 };
        let (s0, s1) = (if i == 0 { s[0] } else { turn }, if i + 1 == k { s[1] } else { turn });
        if i > 0 { // the step from the piece before
            let (wa, di) = if fwd { (-REC, r.o) } else { (0.0, [-r.o[0], -r.o[1]]) };
            walls.push(Run::new(r.p2(u0, wa), di, REC, -turn, turn));
        }
        if broken && fwd && !cs.is_empty() { fore.push([u0, u1]) }
        walls.push(Run { cs: cs.iter().map(|c| c - u0).collect(), p: r.p, fore: broken && fwd, ..Run::new(r.p2(u0, w), d, u1 - u0, s0, s1) });
    }
    (r, walls, fore)
}
/// The three kinds of rows over the street.
#[derive(Clone, Copy, PartialEq)]
enum Row { Tall, Great, Small }
/// Rows of tall arches for f floors (never one): three floors each, the last one or two of two.
fn rows(f: i32) -> Vec<(i32, Row)> {
    let twos = (3 - f % 3) % 3;
    let mut v = vec![(3, Row::Tall); ((f - 2 * twos).max(0) / 3) as usize];
    if f > 1 { v.extend(vec![(2, Row::Tall); twos as usize]) }
    v
}
/// One block of the stack: x0, y0, x1, y1 and the radius of its street corner; its outline; where each side of that stands
/// forward, from and to; its walls; its foot and its rows from there up.
struct Stage { at: [f64; 4], r: f64, ring: Vec<Run>, fore: Vec<Vec<V2>>, walls: Vec<Run>, z: f64, rows: Vec<(i32, Row)> }
impl Stage {
    fn top(&self) -> f64 { self.z + self.rows.iter().map(|r| r.0).sum::<i32>() as f64 * FL }
    fn area(&self) -> f64 { let a = self.at; (a[2] - a[0]) * (a[3] - a[1]) - (1.0 - PI / 4.0) * self.r * self.r }
    fn outline(&self, seg: usize) -> Vec<V2> { self.ring.iter().flat_map(|r| (0..if r.r == 0.0 { 1 } else { seg }).map(|i| r.p2(r.l * i as f64 / seg as f64, 0.0))).collect() }
}

struct B<'a> {
    m: &'a mut Mesh, info: Info, floors: f64, gr: u8,
    /// the narrowest great bay; how many tall arches and how many small ones stand on it
    pm: f64, k: usize, ka: usize,
    /// the street: its floors, its height
    bf: i32, zb: f64,
    /// it has more windows than one can look at one by one
    many: bool,
}
/// An arched opening in a wall: half its width at the face and at the back of its reveal, sill and spring heights.
#[derive(Clone, Copy)]
struct Arch { r: f64, ri: f64, sill: f64, silli: f64, spring: f64 }

impl B<'_> {
    // ------------------------------------------------------------------ drawing on a wall
    /// Four corners in the wall's measures, a to b along it. Round a bend it is a row of narrow ones.
    fn q(&mut self, r: &Run, m: &str, a: V3, b: V3, c: V3, d: V3) {
        let n = if r.r == 0.0 { 1 } else { ((b[0] - a[0]).abs().max((c[0] - d[0]).abs()) / r.r.abs() / self.m.pick(0.14, 0.27, 0.40) - 0.01).ceil().max(1.0) as usize };
        for i in 0..n {
            let f = |p: V3, q: V3, i: usize| if i == 0 { p } else if i == n { q } else { lerp(p, q, i as f64 / n as f64) };
            let k = [f(a, b, i), f(a, b, i + 1), f(d, c, i + 1), f(d, c, i)];
            let v = k.map(|t| r.p(t[0], t[1], t[2]));
            self.m.quad_uv(m, v[0], v[1], v[2], v[3], k.map(|t| [t[0], t[2]]), [0.0; 2]);
        }
    }
    /// A flat piece of wall w out, from u0 to u1.
    #[allow(clippy::too_many_arguments)]
    fn flat(&mut self, r: &Run, m: &str, u0: f64, u1: f64, w: f64, z0: f64, z1: f64) { self.q(r, m, [u0, w, z0], [u1, w, z0], [u1, w, z1], [u0, w, z1]) }
    /// The same, looking inwards.
    #[allow(clippy::too_many_arguments)]
    fn rear(&mut self, r: &Run, m: &str, u0: f64, u1: f64, w: f64, z0: f64, z1: f64) { self.q(r, m, [u1, w, z0], [u0, w, z0], [u0, w, z1], [u1, w, z1]) }
    /// A sheet of glass w out: in pieces of a dozen metres (`look` sorts a longer one wrongly), narrow ones round a bend.
    fn glass(&mut self, r: &Run, m: &str, w: f64, z: V2, u: V2) {
        let (l, top) = (u[1] - u[0], self.floors * FL * 1.02);
        let n = (l / if r.r == 0.0 { 13.0 } else { r.r.abs() * 0.3 }).ceil().max(1.0) as usize;
        for i in 0..n {
            let (a, b) = (u[0] + l * i as f64 / n as f64, u[0] + l * (i + 1) as f64 / n as f64);
            self.m.quad_uv(m, r.p(a, w, z[0]), r.p(b, w, z[0]), r.p(b, w, z[1]), r.p(a, w, z[1]), [[a, z[0]], [b, z[0]], [b, z[1]], [a, z[1]]], [if r.r == 0.0 { b - a } else { l }, top])
        }
    }
    /// A pane that lies flat at height z.
    fn skylight(&mut self, r: &Run, u: V2, w: V2, z: f64) {
        let n = if r.r == 0.0 { 1 } else { 6 };
        for i in 0..n {
            let (a, b) = (u[0] + (u[1] - u[0]) * i as f64 / n as f64, u[0] + (u[1] - u[0]) * (i + 1) as f64 / n as f64);
            self.m.quad_uv("Glass", r.p(a, w[1], z), r.p(b, w[1], z), r.p(b, w[0], z), r.p(a, w[0], z), PANE, [9.0, 99.0]);
        }
    }
    /// A moulding from depth w0 to w1 with mitred ends.
    fn band(&mut self, r: &Run, m: &str, w: V2, z: V2, under: bool) {
        let ([w0, w1], [z0, z1]) = (w, z);
        self.flat(r, m, r.u0(w1), r.u1(w1), w1, z0, z1);
        self.q(r, m, [r.u0(w1), w1, z1], [r.u1(w1), w1, z1], [r.u1(w0), w0, z1], [r.u0(w0), w0, z1]);
        if under { self.q(r, m, [r.u0(w0), w0, z0], [r.u1(w0), w0, z0], [r.u1(w1), w1, z0], [r.u0(w1), w1, z0]) }
    }
    /// A box on the wall. `skip`: b bottom, t top, e ends; it never has a back.
    fn bar(&mut self, r: &Run, m: &str, u: V2, w: V2, z: V2, skip: &str) {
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
    /// The far level's opening: one dark shape before the wall.
    fn void(&mut self, r: &Run, m: &str, c: f64, ra: f64, sill: f64, spring: f64, w: f64) {
        // glass lies in the shade of its reveal: on the sunny sides its paint has to be darker to look the same
        let sun = r.o[0] < -0.5 || r.o[1] < -0.5;
        let m = match (m, sun) { ("Void", false) => "VoidE", ("VoidG", false) => "VoidGE", _ => m };
        if r.r != 0.0 || self.many { // (a bend takes upright strips, closer to it: past its edge one looks behind them)
            let (n, w) = (if self.many { 1 } else { 4 }, if r.r != 0.0 { w / 2.0 } else { w });
            for i in 0..n {
                let (a, b) = (c - ra + 2.0 * ra * i as f64 / n as f64, c - ra + 2.0 * ra * (i + 1) as f64 / n as f64);
                let h = |u: f64| if self.many { spring + ra * 0.86 } else { spanz(ra, u - c, spring) };
                let (ha, hb) = (h(a), h(b));
                self.q(r, m, [a, w, sill], [b, w, sill], [b, w, hb], [a, w, ha]);
            }
            return;
        }
        let p = [[c - ra, sill], [c + ra, sill], [c + ra, spring + ra * 0.2], [c + ra * 0.6, spring + ra * 0.92], [c - ra * 0.6, spring + ra * 0.92], [c - ra, spring + ra * 0.2]].map(|q| r.p(q[0], w, q[1]));
        self.m.poly(m, &p);
    }
    // ------------------------------------------------------------------ arched walls
    /// Every bay is its own cast panel, a shade apart: which shade the one at c wears.
    fn tone(r: &Run, c: f64, seed: Option<i64>) -> &'static str {
        let Some(s) = seed else { return "Stone" };
        let (p, k) = (r.p2(c, 0.0), |t: f64| round_even(t * 3.0) as i64);
        let h = (k(p[0]) * 7349 + k(p[1]) * 9151 + s * 3571).rem_euclid(9973);
        ["Stone", "Stone", "Stone", "Stone2", "Stone2", "Stone3", "Stone3"][((h * 17 / 5) % 7) as usize]
    }
    /// A wall w out with arched openings at `cs`; their reveals splay from a.r to a.ri, `dep` deep.
    #[allow(clippy::too_many_arguments)]
    fn archwall(&mut self, r: &Run, z: V2, cs: &[f64], a: Arch, w: f64, dep: f64, seg: usize, seed: Option<i64>) {
        let [z0, z1] = z;
        // (from further off the strip under the sills is one piece, and a pier starts above it)
        let foot = if self.m.l == 1 && a.sill > z0 + 0.01 { self.flat(r, "Stone", r.u0(w), r.u1(w), w, z0, a.sill); a.sill } else { z0 };
        for i in 0..=cs.len() {
            let (p, n) = (i.checked_sub(1).map(|q| cs[q]), cs.get(i).copied());
            let (f, g) = (p.map_or(r.u0(w), |c| c + a.r), n.map_or(r.u1(w), |c| c - a.r));
            let (s, t) = (p.or(n).map_or("Stone", |c| Self::tone(r, c, seed)), n.or(p).map_or("Stone", |c| Self::tone(r, c, seed)));
            if self.m.near() && s != t { let h = (f + g) / 2.0; self.flat(r, s, f, h, w, foot, z1); self.flat(r, t, h, g, w, foot, z1) } else { self.flat(r, s, f, g, w, foot, z1) }
        }
        for &c in cs {
            let m = Self::tone(r, c, seed);
            if a.sill > foot + 0.01 { self.flat(r, m, c - a.r, c + a.r, w, foot, a.sill) }
            let (p, q) = (curve(c, a.r, a.sill, a.spring, seg), curve(c, a.ri, a.silli, a.spring, seg));
            self.head(r, m, &p, z1, w);
            for i in 0..p.len() - 1 { let (a, b, e, f) = (p[i], p[i + 1], q[i], q[i + 1]); self.q(r, "Reveal", [a[0], w, a[1]], [e[0], -dep, e[1]], [f[0], -dep, f[1]], [b[0], w, b[1]]) }
            if a.silli > foot + 0.01 { self.q(r, "Sill", [c - a.r, w, a.sill], [c + a.r, w, a.sill], [c + a.ri, -dep, a.silli], [c - a.ri, -dep, a.silli]) }
        }
    }
    /// The wall over a round head: two fans, from the upper corners of the bay, that meet over its crown; on a bend upright strips.
    fn head(&mut self, r: &Run, m: &str, p: &[V2], z1: f64, w: f64) {
        let n = p.len() - 2;
        if r.r != 0.0 { for i in 1..n { let (a, b) = (p[i], p[i + 1]); self.q(r, m, [a[0], w, a[1]], [b[0], w, b[1]], [b[0], w, z1], [a[0], w, z1]) } return }
        let at = |q: V2| r.p(q[0], w, q[1]);
        let (top, l, h) = ([(p[1][0] + p[n][0]) / 2.0, z1], [p[1][0], z1], [p[n][0], z1]);
        let mid = 1 + (n - 1) / 2;
        for i in 1..n { let c = if i < mid { l } else { h }; self.m.poly_uv(m, &[at(p[i]), at(p[i + 1]), at(c)], &[p[i], p[i + 1], c], [0.0; 2]) }
        self.m.poly_uv(m, &[at(p[mid]), at(top), at(l)], &[p[mid], top, l], [0.0; 2]);
        self.m.poly_uv(m, &[at(p[mid]), at(h), at(top)], &[p[mid], h, top], [0.0; 2]);
    }
    /// A flat band that follows the inside of an arch (or the outside): its front, and its edge towards the opening.
    #[allow(clippy::too_many_arguments)]
    fn hoop(&mut self, r: &Run, m: &str, c: f64, ra: f64, sill: f64, spring: f64, w: V2, t: f64, seg: usize, out: bool) {
        let (mut p, mut q) = (curve(c, ra, sill, spring, seg), curve(c, if out { ra + t } else { ra - t }, sill, spring, seg));
        if out { std::mem::swap(&mut p, &mut q) }
        let [w0, w1] = w;
        // its edge is only seen from the street
        let edge = sill < LOWER && (out || self.m.near());
        for i in 0..p.len() - 1 {
            let (a, b, e, f) = (p[i], p[i + 1], q[i], q[i + 1]);
            if a == b { continue } // (a ring that starts at the springing has no sides)
            self.q(r, m, [a[0], w1, a[1]], [e[0], w1, e[1]], [f[0], w1, f[1]], [b[0], w1, b[1]]);
            if !edge { continue }
            if out { self.q(r, m, [a[0], w0, a[1]], [a[0], w1, a[1]], [b[0], w1, b[1]], [b[0], w0, b[1]]) }
            else { self.q(r, m, [e[0], w1, e[1]], [e[0], w0, e[1]], [f[0], w0, f[1]], [f[0], w1, f[1]]) }
        }
    }
    /// A ring round the head of an arch, t wide. Where one looks up at it from the street it stands out, on two small blocks.
    #[allow(clippy::too_many_arguments)]
    fn ring(&mut self, r: &Run, c: f64, ra: f64, sp: f64, w: f64, t: f64, seg: usize) {
        let low = sp < LOWER;
        self.hoop(r, "Trim", c, ra, sp, sp, [w, w + if low { 0.09 } else { 0.06 }], t, seg, true);
        if !low || !self.m.near() { return }
        for s in [-1.0, 1.0] { let u = c + s * (ra + t / 2.0); self.bar(r, "Trim", [u - t / 2.0 - 0.03, u + t / 2.0 + 0.03], [w, w + 0.12], [sp - t * 0.9, sp], "") }
    }
    /// Glass behind a row, z.0 to z.1. Two openings beside an outer corner would look into each other: a mitred jamb parts them.
    fn behind(&mut self, r: &Run, g: f64, dep: f64, z: V2) {
        self.glass(r, "Glass", -g, z, [r.u0(-g), r.u1(-g)]);
        if self.m.l == 2 || r.s1 <= 0.0 { return }
        let (v, u) = (r.u1(-g), r.u1(-dep * 0.7));
        self.q(r, "Reveal", [v, -g, z[0]], [u, -dep * 0.7, z[0]], [u, -dep * 0.7, z[1]], [v, -g, z[1]]);
        self.q(r, "Reveal", [u, -dep * 0.7, z[0]], [v, -g, z[0]], [v, -g, z[1]], [u, -dep * 0.7, z[1]]);
    }
    /// Corners to a round head: fewer where there are very many, and fewer high up.
    fn round(&self, n: usize, z: f64) -> usize { n - 2 * (self.many as usize + (z > 60.0) as usize) }
    /// Half a tall arch's opening.
    fn half(&self, r: &Run) -> f64 { let b = self.bay(r) / self.k as f64; (b - (b * 0.27).clamp(0.6, 1.3)) / 2.0 }
    /// The great bay an opening is measured by: a front whose bays are wider has wider openings, up to a point.
    fn bay(&self, r: &Run) -> f64 { r.p.min(self.pm * 1.14) }
    /// A row of tall arches: deep splayed reveals, bronze windows with a slim edge at every floor.
    fn tall(&mut self, r: &Run, z: f64, h: f64, seed: i64) {
        let (ra, dep, g) = (self.half(r), 0.80, 0.90);
        let (ri, cs) = (ra - (ra * 0.2).min(0.26), r.at(self.k));
        let (sp, sl, si, f) = (z + h - 0.70 - ra, z + 0.42, z + 0.52, -dep + 0.01);
        if self.m.l == 2 { for c in cs { self.void(r, "Void", c, ra * 0.86, sl + 1.2, sp, 0.12) } return }
        let (seg, full) = (self.m.pick(self.round(8, z), 4, 0), self.m.near() && !self.many);
        self.archwall(r, [z, z + h], &cs, Arch { r: ra, ri, sill: sl, silli: si, spring: sp }, 0.0, dep, seg, Some(seed));
        self.behind(r, g, dep, [z, z + h]);
        for c in cs {
            if self.m.near() { self.ring(r, c, ra, sp, 0.0, 0.18, seg) }
            if full {
                self.hoop(r, "Bronze", c, ri, si, sp, [-g, f], 0.13, seg, false);
                self.q(r, "Sill", [c - ri, -dep, si], [c + ri, -dep, si], [c + ri, -g, si], [c - ri, -g, si]);
            }
            for q in 1..(h / FL).round() as i32 { let t = z + q as f64 * FL; self.bar(r, "Bronze", [c - ri + 0.1, c + ri - 0.1], [-g, f - 0.02], [t - 0.22, t + 0.24], if full { "be" } else { "bet" }) }
            self.bar(r, "Bronze", [c - 0.045, c + 0.045], [-g, f - 0.05], [si, sp + ri - 0.05], if self.many { "bte" } else { "bt" });
        }
    }
    /// A row of great arches, like the ones at the street.
    fn great(&mut self, r: &Run, z: f64, h: f64, seed: i64) {
        let (ra, dep, g) = ((self.bay(r) / 2.0 - 0.78).min(h * 0.42), 0.86, 0.97);
        let (ri, f, cs) = (ra - 0.34, -dep + 0.01, r.cs.clone());
        let (sp, sl, si) = (z + h - 0.85 - ra, z + 0.42, z + 0.55);
        if self.m.l == 2 { for c in cs { self.void(r, "VoidG", c, ra * 0.86, sl + 1.4, sp, 0.12) } return }
        let seg = self.m.pick(self.round(12, z), 6, 0);
        self.archwall(r, [z, z + h], &cs, Arch { r: ra, ri, sill: sl, silli: si, spring: sp }, 0.0, dep, seg, Some(seed));
        self.behind(r, g, dep, [z, z + h]);
        for c in cs {
            self.ring(r, c, ra, sp, 0.0, 0.26, seg);
            self.hoop(r, "Bronze", c, ri, si, sp, [-g, f], 0.16, seg, false);
            self.q(r, "Sill", [c - ri, -dep, si], [c + ri, -dep, si], [c + ri, -g, si], [c - ri, -g, si]);
            for x in [-0.36, 0.36] { let x = x * ri; self.bar(r, "Bronze", [c + x - 0.08, c + x + 0.08], [-g, f + 0.05], [si, spanz(ri - 0.08, x, sp)], "bt") }
            for x in [-0.68, 0.0, 0.68] { let x = x * ri; self.bar(r, "Bronze", [c + x - 0.035, c + x + 0.035], [-g, f - 0.03], [si, spanz(ri - 0.08, x, sp)], "bt") }
            for q in 1..(h / FL).round() as i32 {
                let t = z + q as f64 * FL;
                let hw = if t + 0.24 < sp { ri - 0.1 } else { spanz(ri - 0.1, t + 0.24 - sp, 0.0) };
                if hw > 0.5 { self.bar(r, "Bronze", [c - hw, c + hw], [-g, f + 0.02], [t - 0.22, t + 0.24], "be") }
            }
        }
    }
    /// The arcade under the cornice: small arches before a dark loggia.
    fn small(&mut self, r: &Run, z: f64, h: f64, seed: i64) {
        let b = self.bay(r) / self.ka as f64;
        let (ra, dep, g, cs) = ((b - (b * 0.32).clamp(0.4, 0.8)) / 2.0, 0.5, 1.35, r.at(self.ka));
        let (sl, sp) = (z + 0.55, z + h - 0.62 - ra);
        if self.m.l == 2 { for c in &r.cs { self.void(r, "VoidA", *c, r.p / 2.0 - PH - 0.1, sl + 0.4, sp - r.p * 0.1, 0.12) } return }
        if self.m.l == 1 { // (two metres of dark behind a thin wall: from there on a flat shape shows the same)
            self.flat(r, "Stone", r.u0(0.0), r.u1(0.0), 0.0, z, z + h);
            for c in cs { self.void(r, "Dark", c, ra, sl, sp, 0.06) }
            return;
        }
        self.archwall(r, [z, z + h], &cs, Arch { r: ra, ri: ra - 0.05, sill: sl, silli: sl + 0.05, spring: sp }, 0.0, dep, 6, Some(seed));
        self.behind(r, g, dep, [z, z + h]);
        for (z, w) in [(sl + 0.05, [-dep, -g]), (z + h - 0.02, [-g, -0.05])] { self.q(r, "Reveal", [r.u0(w[0]), w[0], z], [r.u1(w[0]), w[0], z], [r.u1(w[1]), w[1], z], [r.u0(w[1]), w[1], z]) }
    }
    /// The strong piers of a wall: one between every two great bays, and its corners.
    fn piers(&mut self, r: &Run, z: V2) {
        for i in 0..=r.cs.len() {
            let u = if i == 0 { r.cs[0] - r.p / 2.0 } else { r.cs[i - 1] + r.p / 2.0 };
            let (first, last) = (i == 0, i == r.cs.len());
            // (none in an inner corner: there the bay that stands forward makes the line)
            if first && r.s0 < 0.0 || last && r.s1 < 0.0 { continue }
            let k = [if first { r.u0(PW) } else { u - PH }, if last { r.u1(PW) } else { u + PH }];
            self.flat(r, "Stone", k[0], k[1], PW, z[0], z[1]);
            if !last { self.q(r, "Stone", [k[1], PW, z[0]], [k[1], 0.0, z[0]], [k[1], 0.0, z[1]], [k[1], PW, z[1]]) }
            if !first { self.q(r, "Stone", [k[0], 0.0, z[0]], [k[0], PW, z[0]], [k[0], PW, z[1]], [k[0], 0.0, z[1]]) }
        }
    }
    /// The walls of a stage.
    fn stage(&mut self, s: &Stage, seed: i64) {
        let z = [s.z, s.top()];
        if z[1] <= z[0] { return }
        for r in &s.walls {
            // (a step's face lies level with the strong piers, and reaches into the inner corner)
            if r.cs.is_empty() { self.flat(r, "Stone", r.u0(PW).min(0.0), r.u1(PW).max(r.l), PW, z[0], z[1]); continue }
            if self.m.l == 2 { self.flat(r, "Stone", r.u0(0.0), r.u1(0.0), 0.0, z[0], z[1]) }
            let mut t = s.z;
            for (i, (fl, row)) in s.rows.iter().enumerate() {
                let (h, k) = (*fl as f64 * FL, seed + i as i64);
                // (a bay that stands forward ends in one great arch, like the one at its foot)
                let crown = r.fore && s.rows.get(i + 1).is_none_or(|n| n.1 == Row::Small);
                match row { Row::Tall if !crown => self.tall(r, t, h, k), Row::Small => self.small(r, t, h, k), _ => self.great(r, t, h, k) }
                if i > 0 { if self.m.mid() { self.band(r, "Trim", [0.0, 0.12], [t - 0.26, t + 0.04], true) } else { self.flat(r, "Trim", r.u0(0.12), r.u1(0.12), 0.12, t - 0.30, t + 0.10) } }
                t += h;
            }
            self.piers(r, z);
        }
    }
    /// The cornice all round: a band, blocks, a slab in two steps; on it a low wall with a coping. `k` its size, `back` how
    /// far the walls under it lie back.
    fn cornice(&mut self, ring: &[Run], z: f64, k: f64, back: f64) {
        let (a, b, c, t) = (z + 0.42 * k, z + 0.70 * k, z + 0.95 * k, z + 0.95 * k + LOW);
        for r in ring {
            if self.m.l == 2 {
                self.band(r, "Trim", [-0.36, 1.0 * k], [a, c], true);
                self.band(r, "Stone", [-back, 0.12], [z - 0.3, a], true);
            } else {
                self.band(r, "Trim", [-back, 0.24], [z - 0.42, z + 0.04], true);
                self.flat(r, "Stone", r.u0(0.06), r.u1(0.06), 0.06, z, a);
                let n = if self.m.near() { (r.l / (0.98 * k)).round().max(1.0) } else { 0.0 };
                for q in 0..n as usize { let u = (q as f64 + 0.5) * r.l / n; self.bar(r, "Trim", [u - 0.17 * k, u + 0.17 * k], [0.05, 0.72 * k], [z + 0.04, a], "t") }
                self.band(r, "Trim", [0.0, 0.90 * k], [a, b], true);
                self.band(r, "Trim", [-0.36, 1.12 * k], [b, c], true);
            }
            self.wall(r, [0.0, r.l], [r.s0, r.s1], [c, t], |_| 0.0);
            self.rear(r, "Stone", r.u0(-0.36), r.u1(-0.36), -0.36, z, c);
        }
    }
    /// A low wall with a coping from u.0 to u.1, its ends mitred round a corner (s 1), running on (0) or closed (2); `more`:
    /// how much higher it is at u.
    fn wall(&mut self, r: &Run, u: V2, s: V2, z: V2, more: impl Fn(f64) -> f64) {
        let n = if more((u[0] + u[1]) / 2.0) > 0.0 { self.m.pick(10, 6, 4) } else { 1 };
        let end = |i: usize, w: f64| if i == 0 { u[0] - if s[0] == 1.0 { w } else { 0.0 } } else if i == n { u[1] + if s[1] == 1.0 { w } else { 0.0 } } else { u[0] + (u[1] - u[0]) * i as f64 / n as f64 };
        let h = |i: usize| z[1] + more(u[0] + (u[1] - u[0]) * i as f64 / n as f64);
        for i in 0..n {
            let (ha, hb, e, u) = (h(i), h(i + 1), 0.16, |w: f64| (end(i, w), end(i + 1, w)));
            let ((a, b), (c, d), (f, g), (k, l)) = (u(0.0), u(-0.36), u(0.07), u(-0.43));
            self.q(r, "Stone", [a, 0.0, z[0]], [b, 0.0, z[0]], [b, 0.0, hb - e], [a, 0.0, ha - e]);
            self.q(r, "Stone", [d, -0.36, z[0]], [c, -0.36, z[0]], [c, -0.36, ha - e], [d, -0.36, hb - e]);
            self.q(r, "Trim", [f, 0.07, ha - e], [g, 0.07, hb - e], [g, 0.07, hb], [f, 0.07, ha]);
            self.q(r, "Trim", [l, -0.43, hb - e], [k, -0.43, ha - e], [k, -0.43, ha], [l, -0.43, hb]);
            self.q(r, "Trim", [f, 0.07, ha], [g, 0.07, hb], [l, -0.43, hb], [k, -0.43, ha]);
        }
        for (i, v) in [(0, u[0]), (n, u[1])] {
            if s[(i > 0) as usize] != 2.0 { continue }
            let t = h(i);
            for (m, w0, w1, z0, z1) in [("Stone", -0.36, 0.0, z[0], t - 0.16), ("Trim", -0.43, 0.07, t - 0.16, t)] {
                let (a, b) = if i > 0 { (w1, w0) } else { (w0, w1) };
                self.q(r, m, [v, a, z0], [v, b, z0], [v, b, z1], [v, a, z1]);
            }
        }
    }
    /// The low wall is higher where a bay stands forward: right round both ends of a long block, and in a bow over the door.
    fn raise(&mut self, s: &Stage, z: f64, h: f64) {
        let n = s.ring.len();
        let up = |i: usize| s.fore[i % n].first().is_some_and(|u| u[0] == 0.0);
        for (i, r) in s.ring.iter().enumerate() {
            let ends = !s.fore[i].is_empty();
            // (a short side between two raised corners is raised as a whole)
            if !ends && up(i + 1) && up(i + n - 1) { self.wall(r, [0.0, r.l], [1.0, 1.0], [z, z + h], |_| 0.0) }
            for u in &s.fore[i] {
                let (first, last, mid, half) = (u[0] == 0.0, u[1] == r.l, (u[0] + u[1]) / 2.0, (u[1] - u[0]) / 2.0);
                if first || last { self.wall(r, *u, [if first { 1.0 } else { 2.0 }, if last { 1.0 } else { 2.0 }], [z, z + h], |_| 0.0) }
                else if (mid - r.l / 2.0).abs() < 1.0 { self.wall(r, *u, [2.0, 2.0], [z, z + h], |v| 1.2 * h * (1.0 - ((v - mid) / half).powi(2)).max(0.001)) }
            }
        }
    }
    /// The cupola over the round corner of shape 3: eight arches on a round foot, a small cornice, a low dome.
    fn cupola(&mut self, c: V2, ra: f64, z: V2, k: f64) {
        let (r, [z0, z1], h) = (Run::bend([c[0], c[1] - ra], ra, 2.0 * PI * ra, 4), z, z[1] - z[0]);
        let foot = z0 + h * 0.3;
        self.flat(&r, "Stone", 0.0, r.l, 0.0, z0, if self.m.l == 2 { z1 } else { foot });
        self.band(&r, "Trim", [0.0, 0.16], [foot - 0.22, foot + 0.02], false);
        self.tall(&r, foot, z1 - foot, 91);
        self.band(&r, "Trim", [0.0, 0.16], [z1 - 0.34, z1], true);
        self.band(&r, "Trim", [0.0, 0.62 * k], [z1, z1 + 0.2 * k], true);
        self.band(&r, "Trim", [-0.5, 0.8 * k], [z1 + 0.2 * k, z1 + 0.42 * k], true);
        // the dome: seamed sheet metal, so its flat faces are right
        let (zd, rise, m) = (z1 + 0.42 * k, ra * 0.72, self.m.pick(6, 4, 3));
        self.lathe("Trim", c[0], c[1], zd, &[[ra + 0.12, 0.0], [ra + 0.12, 0.3]], 16, false);
        let prof: Vec<V2> = (0..=m).map(|i| { let t = PI / 2.0 * 0.92 * i as f64 / m as f64; [(ra + 0.12) * t.cos(), 0.3 + rise * t.sin()] }).collect();
        self.lathe("Dome", c[0], c[1], zd, &prof, 16, true);
        self.lathe("Dome", c[0], c[1], zd + 0.2 + rise, &[[0.5, 0.0], [0.42, 0.55], [0.6, 0.62], [0.12, 1.1], [0.05, 2.3]], 8, true);
    }
    // ------------------------------------------------------------------ small things
    fn lathe(&mut self, m: &str, x: f64, y: f64, z: f64, prof: &[V2], n: usize, cap: bool) {
        let n = self.m.pick(n, n.min(16), n.min(10));
        for w in prof.windows(2) { self.m.loft(m, &ngon(x, y, w[0][0], n, 0.5), &ngon(x, y, w[1][0], n, 0.5), z + w[0][1], z + w[1][1]) }
        if cap { let l = prof[prof.len() - 1]; let p: Vec<V3> = ngon(x, y, l[0], n, 0.5).iter().map(|q| at(*q, z + l[1])).collect(); self.m.poly(m, &p) }
    }
    /// The underside of a round thing.
    fn under(&mut self, m: &str, x: f64, y: f64, z: f64, r: f64, n: usize) { if self.m.l > 0 { return } let p: Vec<V3> = ngon(x, y, r, n, 0.5).iter().rev().map(|q| at(*q, z)).collect(); self.m.poly(m, &p) }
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
    /// A stone trough with a clipped hedge in it, h and g high.
    fn trough(&mut self, r: &Run, u: V2, w: V2, z: f64, h: f64, g: f64) {
        if self.m.l == 2 { return }
        self.bar(r, "Trough", u, w, [z, z + h], "b");
        self.rear(r, "Trough", u[0], u[1], w[0], z, z + h);
        let (u, w) = ([u[0] + 0.1, u[1] - 0.1], [w[0] + 0.1, w[1] - 0.1]);
        self.bar(r, "Green", u, w, [z + h, z + h + g], "b");
        self.rear(r, "Green", u[0], u[1], w[0], z + h, z + h + g);
    }
}

// ---------------------------------------------------------------------- the street: one great arch to a bay
#[derive(Clone, Copy, PartialEq)]
enum Fill { Arcade, Shop, Grand, Window, Service }
struct Base { gr: f64, gi: f64, sp: f64, hall: bool }

impl B<'_> {
    fn base(&self) -> Base { let gr = (self.pm / 2.0 - (self.pm * 0.12).clamp(0.55, 0.9)).min(self.zb - 3.9).max(0.8); Base { gr, gi: gr - (gr * 0.17).min(0.45), sp: self.zb - 1.35 - gr, hall: self.bf > 4 } }
    /// Half the glass of a great arch at height z.
    fn wide(&self, z: f64) -> f64 { let Base { gi, sp, .. } = self.base(); if z <= sp { gi } else { spanz(gi, z - sp, 0.0) } }
    fn door_at(&mut self, r: &Run, u: f64, w: f64) { if r.street() { self.info.doors.push(r.p2(u, w)) } }
    /// A blank sign board: a plain flat front, w1 out.
    fn sign(&mut self, r: &Run, u: V2, w: V2, z: V2) {
        self.bar(r, "Sign", u, w, z, "");
        let (bw, bh, c) = (u[1] - u[0], z[1] - z[0], (u[0] + u[1]) / 2.0);
        if bw < 1.6 || bh < 0.35 { return }
        let (p, o) = (r.p2(c, w[1]), r.out(c));
        self.info.boards.push(Board { x: p[0], y: p[1], z: (z[0] + z[1]) / 2.0, face: o[1].atan2(o[0]), w: bw, h: bh });
    }
    /// Bronze window in a great arch from z0 up: three lights and a slim edge at every floor; a tall base has one tall
    /// screen with a single band.
    fn window(&mut self, r: &Run, c: f64, z0: f64) {
        let sg = self.m.pick(12, 6, 4);
        let Base { gi, sp, hall, .. } = self.base();
        let (g, f) = (-BG, -BD + 0.02);
        self.hoop(r, "Bronze", c, gi, z0, sp, [g, f], 0.2, sg, false);
        let posts: [(&[f64], f64, f64); 2] = if hall { [(&[-0.5, 0.0, 0.5], 0.06, 0.05), (&[-0.75, -0.25, 0.25, 0.75], 0.035, -0.04)] } else { [(&[-0.36, 0.36], 0.09, 0.05), (&[-0.68, 0.0, 0.68], 0.035, -0.04)] };
        for (xs, t, d) in posts {
            if !self.m.near() { break }
            for x in xs { let (x, top) = (x * gi, spanz(gi - 0.1, x * gi, sp)); if top > z0 + 0.3 { self.bar(r, "Bronze", [c + x - t, c + x + t], [g, f + d], [z0, top], "bt") } }
        }
        // (a tall hall has a band at its door height and one more every three floors)
        for q in 1..if hall { self.bf - 2 } else { self.bf } {
            if hall && q % 3 != 1 { continue }
            let z = q as f64 * FL + if hall { 0.9 } else { 0.0 };
            if hall && (z - sp).abs() < 2.0 || z - 0.3 < z0 + 1.0 { continue }
            let hw = if z + 0.25 < sp { gi - 0.1 } else { spanz(gi - 0.1, z + 0.25 - sp, 0.0) };
            if hw > 0.8 { self.bar(r, "Bronze", [c - hw, c + hw], [g, f + 0.12], [z - 0.25, z + 0.25], "be") }
        }
        if hall { self.bar(r, "Bronze", [c - gi + 0.1, c + gi - 0.1], [g, f + 0.08], [sp - 0.09, sp + 0.09], "be") }
    }
    /// The plinth round the foot of a pier, from the opening that ends at ua on r to the one that starts at ub on q: the
    /// same wall, or the next one round the corner. Beside a portal (`port`) it stays out of the opening.
    fn plinth(&mut self, r: &Run, ua: f64, q: &Run, ub: f64, port: [bool; 2]) {
        if self.m.l == 2 { return }
        let (g, j) = (0.09, self.base().gr - self.base().gi);
        let [(a0, a1), (b0, b1)] = port.map(|p| if p { (-0.05, -0.05) } else { (g, j + g) });
        let mut p = vec![r.p2(ua - a0, BW + g)];
        if !std::ptr::eq(r, q) { p.push(r.p2(r.u1(BW + g), BW + g)) }
        p.extend([q.p2(ub + b0, BW + g), q.p2(ub + b1, -BD - g), r.p2(ua - a1, -BD - g)]);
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
    /// The great door: a pale arch ring, three orders stepping back, a pale door surround, a bronze screen above, a canopy
    /// hung on two rods.
    fn grand(&mut self, rn: &Run, c: f64) {
        let sg = self.m.pick(12, 6, 4);
        let Base { gr, sp, hall, .. } = self.base();
        let (zb, k) = (self.zb, (gr / 2.6).clamp(0.45, 1.0)); // (a narrow arch has narrower orders, so that a door is left)
        self.hoop(rn, "Trim", c, gr, FLR, sp, [BW - 0.02, BW + 0.30], 0.62_f64.min(rn.p / 2.0 - gr - 0.08), sg, true);
        let (mut r, mut w, mut w0) = (gr, BW, BW + 0.30);
        let steps = |b: &mut Self, m: &str, r: f64, w0: f64, w1: f64| {
            let a = curve(c, r, FLR, sp, sg);
            for e in a.windows(2) { b.q(rn, m, [e[0][0], w0, e[0][1]], [e[0][0], w1, e[0][1]], [e[1][0], w1, e[1][1]], [e[1][0], w0, e[1][1]]) }
        };
        for (dr, dw, m) in [(0.36 * k, 0.50, "Trim"), (0.36 * k, 0.50, "Reveal"), (0.34 * k, 0.45, "Trim")] {
            steps(self, m, r, w0, w - dw);
            w -= dw;
            w0 = w;
            let (a, q) = (curve(c, r, FLR, sp, sg), curve(c, r - dr, FLR, sp, sg));
            for i in 0..a.len() - 1 { let (a, b, e, f) = (a[i], a[i + 1], q[i], q[i + 1]); self.q(rn, m, [a[0], w, a[1]], [e[0], w, e[1]], [f[0], w, f[1]], [b[0], w, b[1]]) }
            r -= dr;
        }
        let g = w - 0.55;
        let (f, z0) = (g + 0.14, FLR + 0.13);
        let (hd, dh) = if hall { (5.0, 3.5) } else { (4.0_f64.min(sp + 0.8), 3.0_f64.min(sp - 0.1)) };
        steps(self, "Bronze", r, w0, g);
        self.glass(rn, "Lobby", g, [FLR, zb - 0.6], [c - r - 0.1, c + r + 0.1]);
        self.q(rn, "Pave", [c - gr, BW, z0], [c + gr, BW, z0], [c + gr, g, z0], [c - gr, g, z0]);
        self.bar(rn, "Pave", [c - gr, c + gr], [BW, BW + 0.6], [0.0, z0], "b");
        self.hoop(rn, "Bronze", c, r, FLR, sp, [g, f], 0.2 * k, sg, false);
        let js = 0.30 * k;
        for u in [[c - r, c - r + js], [c + r - js, c + r]] { self.bar(rn, "Trim", u, [g, f + 0.24], [z0, hd - 0.5], "b") }
        self.bar(rn, "Trim", [c - r, c + r], [g, f + 0.30], [hd - 0.5, hd - 0.02], "");
        let ri = r - js;
        if ri > 1.35 { for s in [-1.0, 1.0] { self.door(rn, c + s * ri * 0.5, ri * 0.80, z0, dh, g, f) } } else { self.door(rn, c, ri * 1.7, z0, dh, g, f) }
        self.info.doors.insert(0, rn.p2(c, BW)); // (the main door comes first)
        self.bar(rn, "Glow", [c - ri + 0.1, c + ri - 0.1], [g, f + 0.06], [dh + 0.3, hd - 0.6], "");
        self.bar(rn, "Gold", [c - ri, c + ri], [g, f + 0.10], [dh + 0.22, dh + 0.30], "");
        for q in -2..=2 { let x = q as f64 * r * 0.32; let t = if q == 0 { 0.09 } else { 0.05 }; self.bar(rn, "Bronze", [c + x - t, c + x + t], [g, f], [hd, spanz(r - 0.1, x, sp)], "bt") }
        if hall { self.bar(rn, "Bronze", [c - r + 0.1, c + r - 0.1], [g, f + 0.05], [sp - 0.1, sp + 0.1], "be") }
        // the canopy: a thick slab with a lit edge, hung from the arch ring on two rods
        let (e, a, b) = (gr + 0.42 * k, BW + 0.34, BW + 1.08);
        self.bar(rn, "Bronze", [c - r + 0.02, c + r - 0.02], [g, a], [hd, hd + 0.26], "");
        self.bar(rn, "Bronze", [c - e, c + e], [a, b - 0.08], [hd, hd + 0.30], "");
        self.q(rn, "Glow", [c - e + 0.15, a + 0.1, hd - 0.012], [c + e - 0.15, a + 0.1, hd - 0.012], [c + e - 0.15, b - 0.2, hd - 0.012], [c - e + 0.15, b - 0.2, hd - 0.012]);
        // (its lid is glazed between bronze ribs: from above it is the first thing one sees of the door)
        for (u, w) in [(c - r + 0.06, [g + 0.3, a]), (c - e + 0.12, [a, b - 0.2])] { self.skylight(rn, [u, 2.0 * c - u], w, hd + 0.36) }
        for q in -2..=2 { let u = c + q as f64 * (r - 0.1) / 2.0; self.bar(rn, "Bronze", [u - 0.055, u + 0.055], [g, b - 0.1], [hd + 0.30, hd + 0.43], "b") }
        self.bar(rn, "Bronze", [c - e, c + e], [a - 0.08, a + 0.05], [hd + 0.30, hd + 0.42], "b");
        self.bar(rn, "Trim", [c - e - 0.03, c + e + 0.03], [b - 0.08, b], [hd + 0.12, hd + 0.44], "");
        self.bar(rn, "Glow", [c - e, c + e], [b - 0.08, b - 0.02], [hd, hd + 0.12], "");
        for s in [-1.0, 1.0] {
            let u = c + s * (gr + 0.24 * k);
            self.rod(rn.p(u, b - 0.2, hd + 0.34), rn.p(u, BW + 0.28, hd + 2.1));
            self.bar(rn, "Gold", [u - 0.12, u + 0.12], [BW + 0.28, BW + 0.38], [hd + 1.98, hd + 2.22], "");
        }
        // a lamp hangs in the arch
        let k = if hall { 1.75 } else { 1.0 };
        let z = if hall { (sp - 0.4).min(9.2) } else { (sp + 0.3).min(7.6) };
        let cz = -0.6;
        self.bar(rn, "Gold", [c - 0.03, c + 0.03], [cz - 0.03, cz + 0.03], [z + 1.2 * k, spanz(gr - 0.4, 0.0, sp)], "");
        self.lamp(rn, c, cz, z, k);
        for s in [-1.0, 1.0] { self.lantern(rn, c + s * (gr + 0.94).min(rn.p / 2.0 - 0.05), BW + 0.45, 3.0) }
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
        let (h0, h1) = (self.wide(3.55), self.wide(4.56));
        self.bar(r, "Bronze", [c - h0, c + h0], [g, f + 0.05], [z, 3.55], "");
        // (round a corner a short board: a name is written on a flat one)
        let s = (self.wide(4.38) - 0.12).min(if r.r == 0.0 { 9.0 } else { 1.1 });
        self.sign(r, [c - s, c + s], [f + 0.05, f + 0.2], [3.6, 4.38]);
        self.bar(r, "Bronze", [c - h1, c + h1], [g, f + 0.1], [4.38, 4.56], "");
        let dx = if r.r > 0.0 { 0.0 } else if n % 2 == 1 { -hw * 0.62 } else { hw * 0.62 };
        self.door(r, c + dx, 1.7, FLR, 2.75, g, f);
        self.door_at(r, c + dx, BW);
        for (a, b) in [(c - hw, c + dx - 0.95), (c + dx + 0.95, c + hw)] {
            if b - a < 0.3 { continue }
            self.bar(r, "Plinth", [a, b], [g, f + 0.12], [0.0, 0.6], "b");
            for x in [(a + b) / 2.0, a + 0.05, b - 0.05] { self.bar(r, "Bronze", [x - 0.05, x + 0.05], [g, f], [0.6, z], "bt") }
        }
        // the awning: sloping cloth with a valance and closed cheeks
        let (x0, x1, w0, w1, zt, zb) = (c - h0 + 0.05, c + h0 - 0.05, f + 0.2, BW + 0.95, 3.55, 2.95);
        for (x, sg) in [(x0, -1.0), (x1, 1.0)] {
            for (s, d) in [(sg, 0.0), (-sg, -0.02 * sg)] {
                if s != sg && !self.m.near() { continue }
                let q = [[x + d, w1, zb - 0.28], [x + d, w0, zt - 0.3], [x + d, w0, zt], [x + d, w1, zb]];
                if s > 0.0 { self.q(r, "Awning", q[0], q[1], q[2], q[3]) } else { self.q(r, "Awning", q[1], q[0], q[3], q[2]) }
            }
        }
        self.q(r, "Awning", [x0, w1, zb], [x1, w1, zb], [x1, w0, zt], [x0, w0, zt]);
        self.flat(r, "Awning", x0, x1, w1, zb - 0.28, zb);
        self.bar(r, "Trim", [x0, x1], [w1 - 0.01, w1 + 0.012], [zb - 0.28, zb - 0.16], "bte");
        if !self.m.near() { return }
        self.q(r, "Awning", [x1, w1, zb - 0.04], [x0, w1, zb - 0.04], [x0, w0, zt - 0.04], [x1, w0, zt - 0.04]);
        self.rear(r, "Awning", x0, x1, w1 - 0.02, zb - 0.28, zb);
    }
    fn fill(&mut self, r: &Run, q: usize, kind: Fill) {
        let c = r.cs[q];
        if kind == Fill::Grand { return self.grand(r, c) }
        let gi = self.base().gi;
        self.glass(r, if kind == Fill::Shop { "Lobby" } else { "Glass" }, -BG, [0.0, self.zb - 0.6], [c - gi - 0.3, c + gi + 0.3]);
        match kind {
            Fill::Shop => self.shop(r, c, q),
            Fill::Service => {
                self.bar(r, "Bronze", [c - gi, c + gi], [-BG, -BD + 0.1], [3.5, 4.0], "");
                self.window(r, c, 4.0);
                for t in 0..7 { let z = FLR + t as f64 * 0.5; self.bar(r, "Sign", [c - gi * 0.62, c + gi * 0.62], [-BG, -BD - 0.02 + 0.05 * (t % 2) as f64], [z, z + 0.5], "e") }
                for s in [-1.0, 1.0] { let u = c + s * gi * 0.81; self.bar(r, "Stone", [u - gi * 0.19, u + gi * 0.19], [-BG, -BD + 0.12], [0.0, 3.5], "") }
            }
            _ => { self.window(r, c, 0.9); self.trough(r, [c - gi + 0.02, c + gi - 0.02], [-0.95, -0.12], 0.62, 0.4, 0.42) }
        }
    }
    /// What stands in each great arch of front i.
    fn fills(&self, ring: &[Run], i: usize) -> Vec<Fill> {
        let (r, n, round) = (&ring[i], ring[i].cs.len(), ring.iter().any(|r| r.r > 0.0));
        let south = r.d[0] > 0.5;
        // the main door: in the round corner if there is one, else in the middle of the south front, among shops of whichever
        // street has room for it
        let main = match self.gr { 1 if round => r.r > 0.0, 1 => south, _ => r.r == 0.0 && n > 2 && (south || ring[0].cs.len() < 3) };
        (0..n).map(|q| {
            // (the round corner counts as one more bay, at the end of the south front and the start of the east one)
            let mid = q == if round { (n / 2).saturating_sub(!south as usize) } else { (n - 1) / 2 };
            match (r.street(), self.gr) {
                (true, 3) => Fill::Arcade,
                (true, _) if mid && main => Fill::Grand,
                (true, 2) => Fill::Shop,
                _ => if r.o[1] > 0.5 && q == n - 1 { Fill::Service } else { Fill::Window },
            }
        }).collect()
    }
    /// The street from afar: a wall with dark openings, the awnings, the moulding. What stands in the openings is still
    /// worked out, for the doors and the boards, and then dropped.
    fn ground_far(&mut self, ring: &[Run]) {
        // on a low building the street is half of what one sees: there the openings stay real ones
        let narrow = ring.iter().any(|r| r.r == 0.0 && r.l < 16.0);
        if self.floors < if self.gr == 3 && !narrow { 25.0 } else { 9.5 } { return self.ground(ring) }
        let was = (self.m.polys.len(), self.m.pts.len(), self.m.uv.len());
        self.m.l = 1;
        self.ground(ring);
        self.m.l = 2;
        self.m.polys.truncate(was.0);
        self.m.pts.truncate(was.1);
        self.m.uv.truncate(was.2);
        let Base { gr, gi, sp, .. } = self.base();
        for (i, r) in ring.iter().enumerate() {
            let zb = self.zb;
            self.flat(r, "Stone", r.u0(BW), r.u1(BW), BW, 0.0, zb);
            for (q, k) in self.fills(ring, i).into_iter().enumerate() {
                let c = r.cs[q];
                let foot = match k { Fill::Grand => 4.4, Fill::Shop => 4.5, Fill::Arcade => zb * 0.28, _ => 1.8 };
                if k == Fill::Grand { self.void(r, "Trim", c, gr + 0.62, 0.0, sp, BW + 0.10) }
                // the floor of the walk shows under its arches
                if k == Fill::Arcade { self.flat(r, "Pave", c - gr + 0.3, c + gr - 0.3, BW + 0.11, 0.1, foot + 0.05) }
                self.void(r, "VoidG", c, gr * if k == Fill::Grand { 0.66 } else { 0.84 }, foot, sp, BW + 0.22);
                if k != Fill::Shop { continue }
                let (a, b, w, z) = (c - gi, c + gi, BW + 0.95, 2.95);
                self.q(r, "Awning", [a, w, z], [b, w, z], [b, BW + 0.23, 3.9], [a, BW + 0.23, 3.9]);
                self.flat(r, "Awning", a, b, w, z - 0.28, z);
            }
            self.band(r, "Trim", [-REC - 0.05, 0.36], [zb - 0.85, zb - 0.01], true);
        }
    }
    fn ground(&mut self, ring: &[Run]) {
        let sg = self.m.pick(12, 6, 4);
        let Base { gr, gi, sp, .. } = self.base();
        let (zb, w) = (self.zb, BW);
        let kinds: Vec<Vec<Fill>> = (0..ring.len()).map(|i| self.fills(ring, i)).collect();
        for (r, kinds) in ring.iter().zip(&kinds) {
            let (cs, n) = (&r.cs, r.cs.len());
            // the wall is drawn once with all its openings: windows have a low wall, the others go down to the pavement
            for i in 0..=n { let (a, b) = (if i > 0 { cs[i - 1] + gr } else { r.u0(w) }, cs.get(i).map_or(r.u1(w), |c| c - gr)); self.flat(r, "Stone", a, b, w, 0.0, zb) }
            for (&c, &k) in cs.iter().zip(kinds) {
                let s0 = if k == Fill::Window { 0.5 } else { 0.0 };
                let (p, q) = (curve(c, gr, s0, sp, sg), curve(c, gi, if s0 > 0.0 { s0 + 0.4 } else { 0.0 }, sp, sg));
                self.head(r, "Stone", &p, zb, w);
                if k != Fill::Grand {
                    self.ring(r, c, gr, sp, w, 0.34, sg);
                    for i in 0..p.len() - 1 { let (a, b, e, f) = (p[i], p[i + 1], q[i], q[i + 1]); self.q(r, "Reveal", [a[0], w, a[1]], [e[0], -BD, e[1]], [f[0], -BD, f[1]], [b[0], w, b[1]]) }
                }
                if s0 > 0.0 {
                    self.q(r, "Trim", [c - gr, w, s0], [c + gr, w, s0], [c + gi, -BD, s0 + 0.4], [c - gi, -BD, s0 + 0.4]);
                    self.bar(r, "Plinth", [c - gr - 0.05, c + gr + 0.05], [w - 0.1, w + 0.07], [0.0, s0 + 0.04], "b");
                }
            }
            for q in 1..n { self.plinth(r, cs[q - 1] + gr, r, cs[q] - gr, [kinds[q - 1] == Fill::Grand, kinds[q] == Fill::Grand]) }
            for (q, k) in kinds.iter().enumerate() { if *k != Fill::Arcade { self.fill(r, q, *k) } }
            if r.street() && self.gr != 1 { for q in 1..n { if kinds[q - 1] != Fill::Grand && kinds[q] != Fill::Grand { self.lantern(r, (cs[q - 1] + cs[q]) / 2.0, BW + 0.45, 3.0) } } }
            // the moulding over the arches and the ledge that starts the rows above
            self.band(r, "Trim", [-REC - 0.05, 0.42], [zb - 0.55, zb - 0.01], true);
            self.band(r, "Trim", [-0.05, 0.24], [zb - 0.95, zb - 0.55], true);
        }
        for i in 0..ring.len() {
            let j = (i + 1) % ring.len();
            let (r, q) = (&ring[i], &ring[j]);
            self.plinth(r, r.cs[r.cs.len() - 1] + gr, q, q.cs[0] - gr, [kinds[i].last() == Some(&Fill::Grand), kinds[j][0] == Fill::Grand]);
        }
        if self.gr == 3 { self.arcade(ring) }
    }
    /// A covered walk behind the arches of both streets, vaulted, with a lit glass wall behind.
    fn arcade(&mut self, ring: &[Run]) {
        let sg = self.m.pick(12, 6, 4);
        let Base { gi, sp, .. } = self.base();
        let zb = self.zb;
        for r in ring.iter().filter(|r| r.street()) {
            if self.m.l == 2 { break }
            let b = r.back();
            self.archwall(&b, [0.0, zb - 0.3], &b.cs, Arch { r: gi, ri: gi, sill: 0.0, silli: 0.0, spring: sp }, BD, -BD, sg, None);
        }
        let (s, e) = (&ring[0], ring.iter().find(|r| r.o[0] > 0.5).unwrap());
        let (x, y) = (e.a[0], -s.a[1]);
        let (x1, x0, y0, y1) = (x - BD, x - BD - WK, -y + BD, -y + BD + WK);
        let cx: Vec<f64> = s.cs.iter().map(|c| s.a[0] + c).collect();
        let cy: Vec<f64> = e.cs.iter().map(|c| e.a[1] + c).collect();
        let hump = |t: f64, c: f64, r: f64, h: f64| if (t - c).abs() < r { h * (1.0 - ((t - c) / r).powi(2)).max(0.0).sqrt() } else { 0.0 };
        let top = |t: f64, cs: &[f64], mid: f64| cs.iter().map(|c| hump(t, *c, gi, gi)).fold(hump(t, mid, WK / 2.0, gi * 0.93), f64::max);
        // (round the corner the vault ends at the wall, and one more barrel comes in from the arch there, on the diagonal)
        let corner = ring.iter().find(|r| r.r > 0.0).map(|r| (r.a[0], r.a[1] + r.r, r.r - BD, r.r));
        let slant = |a: f64, b: f64| corner.map_or(0.0, |(x, y, r, l)| hump(l * (((a - x) + (b - y)) / 2_f64.sqrt() / r).clamp(-1.0, 1.0).asin(), 0.0, gi + 0.1, gi + 0.1));
        let h = |a: f64, b: f64| sp + top(a, &cx, (x0 + x1) / 2.0).max(top(b, &cy, (y0 + y1) / 2.0)).max(slant(a, b));
        // (where the corners of that arch stand on the wall)
        let on = |k: usize| corner.map_or(vec![], |(x, y, r, l)| (0..=sg / 2).map(|q| { let t = -gi * (2.0 * PI * q as f64 / sg as f64).cos() / l - PI / 4.0; if k == 0 { x + r * t.cos() } else { y + r * t.sin() } }).collect::<Vec<_>>());
        let grid = |cs: &[f64], mid: f64, lo: f64, hi: f64, seg: usize, more: Vec<f64>| {
            let r3 = |v: f64| round_even(v * 1000.0) / 1000.0;
            let mut g = vec![r3(lo), r3(hi)];
            g.extend(more.into_iter().map(r3));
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
        let (mut g_x, g_y) = (grid(&cx, (x0 + x1) / 2.0, xw, x1, sg, on(0)), grid(&cy, (y0 + y1) / 2.0, y0, yn, sg, on(1)));
        if self.m.l == 2 { g_x.clear() } // (nobody sees the vaults from up there)
        let pin = |p: V2| match corner { Some((cx, cy, r, _)) if p[0] > cx && p[1] < cy => { let l = (p[0] - cx).hypot(p[1] - cy); if l > r { [cx + (p[0] - cx) * r / l, cy + (p[1] - cy) * r / l] } else { p } } _ => p };
        for a in g_x.windows(2) { for c in g_y.windows(2) {
            let (a, b, c, d) = (a[0], a[1], c[0], c[1]);
            if (c + d) / 2.0 >= y1 && (a + b) / 2.0 <= x0 { continue }
            let k = [[a, d], [b, d], [b, c], [a, c]].map(|p| { let p = pin(p); at(p, h(p[0], p[1])) });
            self.m.quad("Trim", k[0], k[1], k[2], k[3])
        } }
        // the lit glass wall behind the walk, its piers, doors and lamps
        let (is, ie) = (Run::new([xw, y1], [1.0, 0.0], x0 - xw, 0.0, 0.0), Run::new([x0, y1], [0.0, 1.0], yn - y1, 0.0, 0.0));
        for (i, cs, b) in [(is, cx.iter().map(|c| c - xw).collect::<Vec<_>>(), s.p), (ie, cy.iter().map(|c| c - y1).collect(), e.p)] {
            self.glass(&i, "Lobby", 0.0, [0.0, zb - 0.4], [0.0, i.l]);
            let mid = (cs.len() as f64 - 1.0) / 2.0;
            for (n, c) in cs.iter().enumerate() {
                let (a, e) = ((c - b / 2.0).max(0.2), (i.l - 0.2).min(c + b / 2.0));
                if e - a < 1.6 { continue }
                let kind = if e - a > 3.6 && ((n as f64 - mid).abs() <= 0.5 || n % 2 == 0) { Front::Door } else if e - a > 3.0 { Front::Shop } else { Front::Pane };
                self.front(&i, a, e, kind, c + b / 2.0 > i.l - 0.2 - 1.6);
                for s in [-1.0, 1.0] {
                    if e - a < 4.4 { continue }
                    let u = (a + e) / 2.0 + s * (e - a) * 0.34;
                    if (n + (s > 0.0) as usize) % 2 == 1 { let p = i.p2(u, 0.95); self.table(p[0], p[1]) } else { self.trough(&i, [u - 0.75, u + 0.75], [0.35, 1.05], FLR, 0.5, 0.35) }
                }
            }
        }
        // both ends of the walk are glazed shopfronts too, with a lamp over the door
        for i in [Run::new([xw, y0 - 0.3], [0.0, 1.0], y1 - y0 + 0.3, 0.0, 0.0), Run::new([x0, yn], [1.0, 0.0], x1 - x0 + 0.3, 0.0, 0.0)] {
            self.glass(&i, "Lobby", 0.0, [0.0, zb - 0.4], [0.0, i.l]);
            self.front(&i, 0.2, i.l - 0.2, Front::End, true);
            self.door(&i, i.l / 2.0, 1.7, FLR, 2.75, 0.0, 0.215);
            self.bar(&i, "Trim", [0.4, i.l - 0.4], [0.0, 0.18], [4.4, 5.0], "");
            for s in [-1.0, 1.0] { let u = i.l / 2.0 + s * 0.95; self.bar(&i, "Glow", [u - 0.1, u + 0.1], [0.2, 0.42], [2.0, 2.7], ""); self.bar(&i, "Gold", [u - 0.13, u + 0.13], [0.2, 0.45], [2.7, 2.8], "") }
        }
        let lamps: Vec<V2> = cx.iter().map(|c| [*c, (y0 + y1) / 2.0]).chain(cy.iter().skip(corner.is_none() as usize).map(|c| [(x0 + x1) / 2.0, *c])).collect();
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

// ---------------------------------------------------------------------- the whole building
/// How the floors are parted: those of the street, and for each stage its rows from below. `most`: stages at the most.
fn plan(n: i32, shape: u8, most: usize) -> (i32, Vec<Vec<(i32, Row)>>) {
    let mut bf = match n { ..=4 => 2, 5..=14 => 3, 15..=35 => 4, 36..=59 => 5, _ => 7 }.min(n);
    // the arcade under the cornice, and the row of great arches under that
    let small = match n { ..=2 => 0, 3..=19 => 1, 20..=44 => 2, _ => 3 };
    // what steps back: the stages over the first
    let back: Vec<i32> = if shape != 2 || n < 3 { vec![] } else { match n { ..=17 => &[0.30][..], 18..=44 => &[0.23, 0.18], _ => &[0.20, 0.15, 0.13] }.iter().take(most - 1).map(|k| ((n as f64 * k).round() as i32).max(1)).collect() };
    let great = if shape == 2 { 0 } else { match n { ..=17 => 0, 18..=29 => 3, 30..=49 => 4, _ => 5 } };
    let last = back.is_empty();
    let top = if last { small + great } else { 0 };
    // (a row of tall arches has two floors at least)
    let mut f = n - back.iter().sum::<i32>() - bf - top;
    if f == 1 { if n < 8 && bf > 2 { bf -= 1; f += 1 } else { bf += 1; f -= 1 } }
    let mut low = rows(f);
    if n >= 36 && last { // a tall shaft is parted by one more row of great arches, half way up
        low = rows(f - great);
        low.insert(low.len() / 2, (great, Row::Great));
    }
    if last { if great > 0 { low.push((great, Row::Great)) } if small > 0 { low.push((small, Row::Small)) } }
    let mut all = vec![low];
    for (i, u) in back.iter().enumerate() {
        let s = if i + 1 < back.len() { 0 } else if *u < 3 { *u } else if u - small == 1 { small + 1 } else { small };
        let mut v = rows(u - s);
        if s > 0 { v.push((s, Row::Small)) }
        all.push(v);
    }
    (bf, all)
}
pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (n, sh) = (lot.floors.max(2) as i32, lot.shape);
    let (x, y) = (lot.w / 2.0 - 0.65, lot.d / 2.0 - 0.65);
    // very tall and very large towers have larger bays (as far as a narrow one has room): arches keep in scale with the whole
    let big = ((n as f64 - 42.0) / 28.0).max((2.0 * (lot.w + lot.d) * n as f64 - 4500.0) / 4500.0).clamp(0.0, 1.0).min(((2.0 * x.min(y) - 13.0) / 9.0).max(0.0));
    let cp = (0.06 * x.min(y)).clamp(0.4, 0.9); // the stone beside a corner
    let round = sh == 3;
    let (w, d) = (2.0 * x - if round { cp } else { 2.0 * cp }, 2.0 * y - if round { cp } else { 2.0 * cp });
    let (ns, ne) = bays(w, d, 7.1 + 2.9 * big, round);
    let (px, py) = (w / ns as f64, d / ne as f64);
    // the round corner: a quarter circle as long as the mean of the bays on both sides of it
    let rr = if round { (px + py) / PI / (1.0 + (1.0 / ns as f64 + 1.0 / ne as f64) / PI) } else { 0.0 };
    // each step back takes half a great bay at both ends of a front, as long as one bay is left there
    let step = |q: usize| { let f = |n: usize, p: f64| (0..q.min(n - 1)).take_while(|i| p * (n - i - 1) as f64 + 2.0 * cp > 5.8).count(); (f(ns, px), f(ne, py)) };
    let most = 1 + (1..3).take_while(|q| step(*q) != step(*q - 1)).count();
    let (bf, plan) = plan(n, sh, most);
    let zb = bf as f64 * FL;
    let (mut stages, mut z): (Vec<Stage>, f64) = (vec![], zb);
    for (q, rows) in plan.into_iter().enumerate() {
        let (i, j) = step(q);
        let (x, y) = (x - i as f64 * px / 2.0, y - j as f64 * py / 2.0);
        let near = |l: f64, p: f64| ((l - 2.0 * cp) / p).round().max(1.0) as usize;
        let (nn, nw) = if round { (near(2.0 * x, px), near(2.0 * y, py)) } else { (ns - i, ne - j) };
        let flags = |n: usize| if q == 0 { breaks(n) } else { vec![false; n] };
        // (the round corner counts as the last bay of both its fronts)
        let (fs, fe) = if round { (flags(ns + 1)[..ns].to_vec(), flags(ne + 1)[1..].to_vec()) } else { (flags(ns - i), flags(ne - j)) };
        let (c, s) = if round { (0.0, 0.0) } else { (cp, 1.0) };
        let mut st = Stage { at: [-x, -y, x, y], r: rr, ring: vec![], fore: vec![], walls: vec![], z, rows };
        let mut sides = vec![
            front([-x, -y], [1.0, 0.0], 2.0 * x - rr, [cp, c], [1.0, s], &fs),
            front([x, -y + rr], [0.0, 1.0], 2.0 * y - rr, [c, cp], [s, 1.0], &fe),
            front([x, y], [-1.0, 0.0], 2.0 * x, [cp, cp], [1.0, 1.0], &flags(nn)),
            front([-x, y], [0.0, -1.0], 2.0 * y, [cp, cp], [1.0, 1.0], &flags(nw)),
        ];
        if round { let r = Run::bend([x - rr, -y], rr, PI / 2.0 * rr, 1); sides.insert(1, (r.clone(), vec![r], vec![])) }
        for (r, w, f) in sides { st.ring.push(r); st.walls.extend(w); st.fore.push(f) }
        z = st.top();
        stages.push(st);
    }
    let pm = stages[0].ring.iter().map(|r| r.p).fold(f64::MAX, f64::min);
    let k = if pm > 8.1 && big < 0.5 { 3 } else { 2 };
    let ka = k * if pm / k as f64 > 2.9 { 2 } else { 1 } + (pm / k as f64 > 2.2 && pm / k as f64 <= 2.9 && k == 2) as usize;
    let mut b = B { m, info: Info { pave: FLR, foot: crate::Foot { floors: bf as u32, z: zb, each: FL }, ..Info::default() }, floors: n as f64, gr: lot.ground, pm, k, ka, bf, zb, many: stages.iter().map(|s| s.ring.iter().map(|r| r.cs.len()).sum::<usize>() * k * s.rows.len()).sum::<usize>() > 240 };
    if b.m.l == 2 { b.ground_far(&stages[0].ring) } else { b.ground(&stages[0].ring) }
    // ---- the stages, their cornices and roofs
    let heft = 1.0 + 0.35 * ((n as f64 - 10.0) / 25.0).clamp(0.0, 1.0); // (a cornice in scale with what it crowns)
    for (i, s) in stages.iter().enumerate() {
        let last = i + 1 == stages.len();
        b.stage(s, 10 * i as i64);
        let k = heft * if last { 1.0 } else { 0.72 };
        b.cornice(&s.ring, s.top(), k, if s.fore.iter().all(|f| f.is_empty()) { 0.0 } else { REC });
        if last && sh == 1 { b.raise(s, s.top() + 0.95 * k + LOW, 0.8 * k) }
        let (z, seg) = (s.top() + 0.02, b.m.pick(12, 6, 4));
        let p: Vec<V3> = s.outline(seg).iter().map(|p| at(*p, z)).collect();
        b.m.poly("Pave", &p);
        if last { continue }
        // a clipped hedge along the terrace, a piece to every other bay of both streets
        let t = &stages[i + 1];
        for r in t.ring.iter().filter(|r| r.street()) {
            let room = if r.o[1] < -0.5 { t.at[1] - s.at[1] } else { s.at[2] - t.at[2] };
            if room < 2.0 { continue }
            for c in r.cs.iter().step_by(2) { b.trough(r, [c - r.p * 0.3, c + r.p * 0.3], [room - 1.35, room - 0.55], z, 0.45, 0.4) }
        }
    }
    let top = &stages[stages.len() - 1];
    let z = top.top();
    if round { let ra = (rr * 0.72).min(3.6 * heft); b.cupola([x - rr, -y + rr], ra, [z, z + (ra * 1.9).max(5.2)], 0.9 * heft) }
    // ---- pavement, the free roof, facts
    b.m.prism("Pave", &rect(-lot.w / 2.0, -lot.d / 2.0, lot.w / 2.0, lot.d / 2.0), 0.0, FLR, Some("Pave"), None);
    let e = 0.52;
    let mut t = Tray { x0: top.at[0] + e, y0: top.at[1] + e, x1: top.at[2] - e, y1: top.at[3] - e, z: z + 0.03 };
    if round { // what the cupola leaves: the roof beside it or behind it, whichever is larger
        let (a, c) = (Tray { x1: x - 1.9 * rr, ..t }, Tray { y0: -y + 1.9 * rr, ..t });
        t = if a.area() > c.area() { a } else { c };
    }
    if (t.x1 - t.x0).min(t.y1 - t.y0) >= 4.0 { b.info.trays.push(t) } else { b.info.eaves = z }
    let walk = |r: &Run| if lot.ground == 3 && r.street() { r.l * (BD + WK) } else { 0.0 };
    b.info.area = stages.iter().map(|s| s.area() * s.rows.iter().map(|r| r.0).sum::<i32>() as f64).sum::<f64>() + bf as f64 * (stages[0].area() - stages[0].ring.iter().map(walk).sum::<f64>());
    b.info
}
