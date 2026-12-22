//! Gilt brick tower, after the American Radiator Building (New York 1924, Raymond Hood): a warm charcoal brick shaft
//! whose piers run unbroken from a stone arcade to gold pinnacles; the plan sheds its corners, then its arms, until only
//! a gold lantern is left. One shape, one street level.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// floors in the stone base
const BF: i64 = 4;
/// the glass stands this far behind the brick, the piers this far before it
const BACK: f64 = 0.55;
const PO: f64 = 0.5;

fn octa(x: f64, y: f64, c: f64, e: f64) -> Vec<V2> { vec![[-x + c, -y], [x - c, -y], [x, -y + e], [x, y - e], [x - c, y], [-x + c, y], [-x, y - e], [-x, -y + e]] }
fn area(p: &[V2]) -> f64 { 0.5 * (0..p.len()).map(|i| { let (a, b) = (p[i], p[(i + 1) % p.len()]); a[0] * b[1] - b[0] * a[1] }).sum::<f64>() }
/// a ring pushed in by s with mitred corners
fn offset(p: &[V2], s: f64) -> Vec<V2> {
    let n = p.len();
    (0..n).map(|i| {
        let (z, a, b) = (p[(i + n - 1) % n], p[i], p[(i + 1) % n]);
        let (l1, l2) = ((a[0] - z[0]).hypot(a[1] - z[1]), (b[0] - a[0]).hypot(b[1] - a[1]));
        let (o1, o2) = ([(a[1] - z[1]) / l1, -(a[0] - z[0]) / l1], [(b[1] - a[1]) / l2, -(b[0] - a[0]) / l2]);
        let k = 1.0 + o1[0] * o2[0] + o1[1] * o2[1];
        [a[0] - (o1[0] + o2[0]) / k * s, a[1] - (o1[1] + o2[1]) / k * s]
    }).collect()
}
fn onring(p: V2, ring: &[V2]) -> bool {
    let tol = 0.06;
    edges(ring).iter().any(|g| {
        let (x, y) = (p[0] - g.a[0], p[1] - g.a[1]);
        let (u, w) = (x * g.d[0] + y * g.d[1], x * g.o[0] + y * g.o[1]);
        -tol <= u && u <= g.l + tol && w.abs() < tol
    })
}
/// a wall that runs skew to the street
fn skew(g: &Edge) -> bool { g.d[0].abs().min(g.d[1].abs()) > 0.1 }

/// Pieces are placed on a wall: u along it, w out of it, z up.
#[derive(Clone, Copy)]
struct Wall { a: V2, d: V2, o: V2 }
impl Wall {
    fn of(g: &Edge) -> Wall { Wall { a: g.a, d: g.d, o: g.o } }
    fn p(&self, u: f64, w: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * w, self.a[1] + self.d[1] * u + self.o[1] * w, z] }
    fn at(&self, u: f64, w: f64) -> V2 { let q = self.p(u, w, 0.0); [q[0], q[1]] }
    fn along(&self, p: V2) -> f64 { (p[0] - self.a[0]) * self.d[0] + (p[1] - self.a[1]) * self.d[1] }
}
/// The corner where wall `g` ends and wall `n` begins, seen by a pier that wraps it.
#[derive(Clone, Copy)]
struct Corner { v: V2, g: Edge, n: Edge }
impl Corner {
    fn of(g: &Edge, n: &Edge) -> Corner { Corner { v: [g.a[0] + g.d[0] * g.l, g.a[1] + g.d[1] * g.l], g: *g, n: *n } }
    /// the way the corner looks
    fn out(&self) -> V2 { let k = norm([self.g.o[0] + self.n.o[0], self.g.o[1] + self.n.o[1], 0.0]); [k[0], k[1]] }
}
/// What a pier is made of: front, sides, edges, and the lid if it has one; `shut` closes its back from that height up.
#[derive(Clone, Copy)]
struct Pier<'a> { m: &'a str, side: &'a str, ed: &'a str, cap: Option<&'a str>, shut: Option<f64> }
fn one(m: &str, cap: bool) -> Pier<'_> { Pier { m, side: m, ed: m, cap: cap.then_some(m), shut: None } }
/// Sides a slab shows besides its front and top (a bar's ends only close up).
#[derive(Clone, Copy, PartialEq)]
enum S { Top, Ends, Under, All, Bar }
use S::*;
struct Arch<'a> { o0: f64, o1: f64, spring: f64, rise: f64, w: f64, depth: f64, seg: usize, sill: Option<f64>, rev: &'a str, trim: Option<&'a str>, tw: f64 }
struct Tier { p: Vec<V2>, f0: i64, f1: i64 }

struct G<'a> { m: &'a mut Mesh, h: f64, rnd: Rand, cx: Vec<f64>, cy: Vec<f64>, nx: usize, ny: usize, zb: f64 }

impl G<'_> {
    // ------------------------------------------------------------------ pieces
    /// a face `thin` metres across leaves at the level that can not show it; near, the thinnest are drawn close up only
    fn q(&mut self, thin: f64, m: &str, a: V3, b: V3, c: V3, d: V3) {
        if thin < THIN[self.m.l as usize] { return }
        let was = self.m.fine;
        self.m.fine = was || self.m.l == 0 && thin < FINE;
        self.m.quad(m, a, b, c, d);
        self.m.fine = was;
    }
    fn face(&mut self, w: &Wall, m: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) { self.m.quad(m, w.p(u0, o, z0), w.p(u1, o, z0), w.p(u1, o, z1), w.p(u0, o, z1)) }
    #[allow(clippy::too_many_arguments)]
    fn slab(&mut self, w: &Wall, m: &str, u0: f64, u1: f64, w0: f64, w1: f64, z0: f64, z1: f64, s: S) {
        let (l, t, h) = ((u1 - u0).abs(), (w1 - w0).abs(), (z1 - z0).abs());
        self.q(l.min(h), m, w.p(u0, w1, z0), w.p(u1, w1, z0), w.p(u1, w1, z1), w.p(u0, w1, z1));
        self.q(l.min(t) * 0.7, m, w.p(u0, w1, z1), w.p(u1, w1, z1), w.p(u1, w0, z1), w.p(u0, w0, z1));
        if s == Ends || s == All || s == Bar && self.m.near() {
            let t = if s == Bar { 0.0 } else { t };
            self.q(h.min(t) * 0.6, m, w.p(u1, w1, z0), w.p(u1, w0, z0), w.p(u1, w0, z1), w.p(u1, w1, z1));
            self.q(h.min(t) * 0.6, m, w.p(u0, w0, z0), w.p(u0, w1, z0), w.p(u0, w1, z1), w.p(u0, w0, z1));
        }
        if (s == Under || s == All) && self.m.near() { self.q(l.min(t), m, w.p(u0, w0, z0), w.p(u1, w0, z0), w.p(u1, w1, z0), w.p(u0, w1, z0)) }
    }
    fn glass(&mut self, w: &Wall, m: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        let l = u1 - u0;
        self.m.quad_uv(m, w.p(u0, o, z0), w.p(u1, o, z0), w.p(u1, o, z1), w.p(u0, o, z1), [[0.0, z0], [l, z0], [l, z1], [0.0, z1]], [l, self.h * 1.05])
    }
    /// wall panel u0..u1, z0..z1 with an arched opening, its reveal and a raised trim
    fn arch(&mut self, w: &Wall, m: &str, u0: f64, u1: f64, z0: f64, z1: f64, a: Arch) {
        let (o0, o1, e0, e1, rev, seg) = (a.o0, a.o1, a.w, a.w - a.depth, a.rev, self.m.pick(a.seg, a.seg / 2, 2));
        let sl = a.sill.unwrap_or(z0);
        let (c, r) = ((o0 + o1) / 2.0, (o1 - o0) / 2.0);
        let bow = |r: f64, h: f64| -> Vec<V2> { (0..=seg).map(|i| { let t = PI * i as f64 / seg as f64; [c - r * t.cos(), a.spring + h * t.sin()] }).collect() };
        let p = bow(r, a.rise);
        if o0 > u0 + 0.01 { self.face(w, m, u0, o0, e0, z0, z1) }
        if u1 > o1 + 0.01 { self.face(w, m, o1, u1, e0, z0, z1) }
        if sl > z0 + 0.01 { self.face(w, m, o0, o1, e0, z0, sl) }
        if sl > 0.0 { self.m.quad(rev, w.p(o0, e0, sl), w.p(o1, e0, sl), w.p(o1, e1, sl), w.p(o0, e1, sl)) }
        for q in p.windows(2) {
            let (a, b) = (q[0], q[1]);
            self.m.quad(m, w.p(a[0], e0, a[1]), w.p(b[0], e0, b[1]), w.p(b[0], e0, z1), w.p(a[0], e0, z1));
            self.m.quad(rev, w.p(a[0], e1, a[1]), w.p(b[0], e1, b[1]), w.p(b[0], e0, b[1]), w.p(a[0], e0, a[1]));
        }
        self.m.quad(rev, w.p(o0, e0, sl), w.p(o0, e1, sl), w.p(o0, e1, a.spring), w.p(o0, e0, a.spring));
        self.m.quad(rev, w.p(o1, e1, sl), w.p(o1, e0, sl), w.p(o1, e0, a.spring), w.p(o1, e1, a.spring));
        if let Some(t) = a.trim {
            let round = |b: f64, v: Vec<V2>| { let mut q = vec![[o0 - b, sl]]; q.extend(v); q.push([o1 + b, sl]); q };
            let (p, q, e, tw) = (round(0.0, p), round(a.tw, bow(r + a.tw, a.rise + a.tw)), e0 + 0.07, a.tw);
            for i in 0..p.len() - 1 {
                let (a, b, q, r) = (p[i], p[i + 1], q[i], q[i + 1]);
                self.q(tw, t, w.p(a[0], e, a[1]), w.p(b[0], e, b[1]), w.p(r[0], e, r[1]), w.p(q[0], e, q[1]));
                self.q(0.07, t, w.p(q[0], e, q[1]), w.p(r[0], e, r[1]), w.p(r[0], e0, r[1]), w.p(q[0], e0, q[1]));
                self.q(0.07, t, w.p(b[0], e, b[1]), w.p(a[0], e, a[1]), w.p(a[0], e0, a[1]), w.p(b[0], e0, b[1]));
            }
        }
    }
    /// faces from a ring up to a point
    fn point(&mut self, m: &str, r: &[V2], z: f64, tip: V3) { for i in 0..r.len() { self.m.poly(m, &[at(r[i], z), at(r[(i + 1) % r.len()], z), tip]) } }
    /// stepped gold finial, square to the wall normal o: block, shoulder, tapering shaft, point
    /// (`row`: how wide its pier is, for one of a row along a wall; far off that is a flat tooth in the plane of the wall)
    fn pinnacle(&mut self, p: V2, o: V2, z: f64, h: f64, w: f64, row: f64) {
        let d = [-o[1], o[0]];
        // counter-clockwise from its back left
        let ring = |k: f64| -> Vec<V2> { [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)].iter().map(|(x, y)| [p[0] - d[0] * x * k / 2.0 + o[0] * y * k / 2.0, p[1] - d[1] * x * k / 2.0 + o[1] * y * k / 2.0]).collect() };
        if self.m.l == 2 { // far off one point of the same bulk
            let q = ring(w * if row > 0.0 { 1.7 } else { 1.35 });
            if row > 0.0 {
                let z = z - 1.0; // its foot in the slope behind the pier
                let (a, b, c) = (at(lerp2(q[0], q[3], 0.5), z), at(lerp2(q[1], q[2], 0.5), z), [p[0], p[1], z + 1.0 + h]);
                self.m.poly("Gold", &[a, b, c]);
                self.m.poly("Gold", &[b, a, c]);
            } else { self.point("Gold", &q, z, [p[0], p[1], z + h]) }
            return;
        }
        let near: &[(f64, f64)] = &[(1.12, 0.0), (1.12, 0.16), (0.86, 0.22), (0.80, 0.56), (0.50, 0.66), (0.42, 0.88), (0.05, 1.0)];
        let foot = 1.14f64.max((row + 0.04) / w); // it covers its pier
        let mid: &[(f64, f64)] = if row > 0.0 { &[(foot, 0.0), (0.80, 0.56), (0.05, 1.0)] } else { &[(foot, 0.0), (1.10, 0.20), (0.76, 0.56), (0.05, 1.0)] };
        let l = self.m.pick(near, mid, near);
        let n = l.len() - 2; // the last step runs to a true point (the script leaves a hole of 5 cm in it)
        for q in l[..=n].windows(2) { self.m.loft("Gold", &ring(w * q[0].0), &ring(w * q[1].0), z + h * q[0].1, z + h * q[1].1) }
        self.point("Gold", &ring(w * l[n].0), z + h * l[n].1, [p[0], p[1], z + h]);
        let foot: Vec<V3> = ring(w * 1.12).iter().rev().map(|q| at(*q, z)).collect();
        self.m.close_up(|m| m.poly("Gold", &foot)); // it overhangs its pier (the script leaves it open below)
        if self.m.l > 0 { return }
        let c = w * 0.13;
        for (sx, sy) in [(0.0, 1.0), (1.0, 0.0), (-1.0, 0.0)] {
            let o = [o[0] * sy + d[0] * sx, o[1] * sy + d[1] * sx];
            let f = |u: f64, k: f64, t: f64| [p[0] + o[0] * (w * k / 2.0 + 0.035) - o[1] * u, p[1] + o[1] * (w * k / 2.0 + 0.035) + o[0] * u, z + h * t];
            self.m.poly("Bronze", &[f(-c, 0.85, 0.26), f(c, 0.85, 0.26), f(c, 0.82, 0.45), f(0.0, 0.81, 0.53), f(-c, 0.82, 0.45)]);
        }
        if h > 4.0 {
            for q in ring(w * 1.12) {
                let (x, y, e) = (p[0] + (q[0] - p[0]) * 0.80, p[1] + (q[1] - p[1]) * 0.80, w * 0.13);
                let q = |k: f64| rect(x - e * k, y - e * k, x + e * k, y + e * k);
                self.m.loft("Gold", &q(1.0), &q(0.9), z + h * 0.16, z + h * 0.27);
                self.point("Gold", &q(0.9), z + h * 0.27, [x, y, z + h * 0.40]);
            }
        }
    }
    /// gold drip on the face of a pier, narrowing downwards
    fn tongue(&mut self, w: &Wall, u: f64, o: f64, z: f64, l: f64) {
        if self.m.l == 2 { return }
        if self.m.l == 1 { return self.m.quad("Gold", w.p(u - 0.12, o, z - l * 0.95), w.p(u + 0.12, o, z - l * 0.95), w.p(u + 0.21, o, z), w.p(u - 0.21, o, z)) }
        let k = 0.42;
        self.m.poly("Gold", &[w.p(u - k * 0.18, o, z - l), w.p(u + k * 0.18, o, z - l), w.p(u + k / 2.0, o, z - l * 0.45), w.p(u + k / 2.0, o, z), w.p(u - k / 2.0, o, z), w.p(u - k / 2.0, o, z - l * 0.45)]);
    }
    fn posts(&mut self, s: &[V2], mats: &[&str], z0: f64, z1: f64, k: Pier) {
        let n = s.len();
        if self.m.l == 2 { // a wedge: behind its front it slopes down to the roof
            let top: Vec<V3> = (0..n).map(|i| at(s[i], if i == 0 || i == n - 1 { k.shut.unwrap_or(z1) } else { z1 })).collect();
            for i in 0..n - 1 { self.m.quad(mats[i], at(s[i], z0), at(s[i + 1], z0), top[i + 1], top[i]) }
            if k.shut.is_some() { self.m.poly(mats[1], &top) }
            return;
        }
        for i in 0..n - 1 {
            let thin = if k.m == "Band" && (i == 0 || i == n - 2) { 0.0 } else { 1.0 }; // a belt's own slab hides the sides of what wraps the pier
            self.q(thin, mats[i], at(s[i], z0), at(s[i + 1], z0), at(s[i + 1], z1), at(s[i], z1))
        }
        if let Some(c) = k.cap { let z = if c == "Brick" { z1 - 0.02 } else { z1 }; self.m.poly(c, &s.iter().map(|q| at(*q, z)).collect::<Vec<_>>()) } // a brick lid lies just under the paving it meets
        if k.shut.is_some() { let q: Vec<V3> = s.iter().map(|q| at(*q, z1)).collect(); self.m.close_up(|m| m.poly(k.m, &q)) } // round the finial's foot (the script leaves it open)
        if let Some(z) = k.shut.filter(|_| self.m.mid()) { self.m.quad(k.m, at(s[n - 1], z), at(s[0], z), at(s[0], z1), at(s[n - 1], z1)) }
    }
    /// further off a pier is a plain block: a brick one far away, in the mean colour of its front and its edges; a belt or gold one sooner
    fn plain<'b>(&self, k: &Pier<'b>) -> Option<&'b str> { match (self.m.l, k.m == k.ed) { (0, _) | (1, false) => None, (_, true) => Some(k.m), _ => Some("Pier") } }
    #[allow(clippy::too_many_arguments)]
    fn pier(&mut self, w: &Wall, u: f64, z0: f64, z1: f64, wd: f64, back: f64, out: f64, k: Pier) {
        let (b, h) = (0.17f64.min(wd * 0.2), wd / 2.0);
        if let Some(m) = self.plain(&k) { return self.posts(&[[-h, -back], [-h, out], [h, out], [h, -back]].map(|q| w.at(u + q[0], q[1])), &[k.side, m, k.side], z0, z1, k) }
        let s = [[-h, -back], [-h, out - b], [-h + b, out], [h - b, out], [h, out - b], [h, -back]].map(|q| w.at(u + q[0], q[1]));
        self.posts(&s, &[k.side, k.ed, k.m, k.ed, k.side], z0, z1, k)
    }
    #[allow(clippy::too_many_arguments)]
    fn cornerpier(&mut self, c: &Corner, z0: f64, z1: f64, hw: f64, back: f64, out: f64, k: Pier) {
        let (v, d1, o1, d2, o2) = (c.v, c.g.d, c.g.o, c.n.d, c.n.o);
        let t = 1.0 + o1[0] * o2[0] + o1[1] * o2[1];
        let g = |d: V2, s: f64, o: V2, w: f64| [v[0] + d[0] * s + o[0] * w, v[1] + d[1] * s + o[1] * w];
        let mit = [v[0] + (o1[0] + o2[0]) / t * out, v[1] + (o1[1] + o2[1]) / t * out];
        if let Some(m) = self.plain(&k) { return self.posts(&[g(d1, -hw, o1, -back), g(d1, -hw, o1, out), mit, g(d2, hw, o2, out), g(d2, hw, o2, -back)], &[k.side, m, m, k.side], z0, z1, k) }
        let e = 0.18;
        let s = [g(d1, -hw, o1, -back), g(d1, -hw, o1, out), [mit[0] - d1[0] * e, mit[1] - d1[1] * e], [mit[0] + d2[0] * e, mit[1] + d2[1] * e], g(d2, hw, o2, out), g(d2, hw, o2, -back)];
        self.posts(&s, &[k.side, k.m, k.ed, k.m, k.side], z0, z1, k)
    }
    /// bay lines on a wall: the pier grid of the whole tower on the lower tiers, an odd number of even bays elsewhere
    fn breaks(&self, e: &Edge, ti: usize) -> Vec<f64> {
        let mut g: Vec<f64> = vec![];
        if ti < 3 {
            let k = if e.d[0].abs() > 0.99 { 0 } else if e.d[1].abs() > 0.99 { 1 } else { 2 };
            if k < 2 { for c in if k == 0 { &self.cx } else { &self.cy } { for s in [-1.0, 1.0] { g.push((s * c - e.a[k]) * e.d[k]) } } }
            g.retain(|v| 1.5 < *v && *v < e.l - 1.5);
            g.sort_by(|a, b| a.partial_cmp(b).unwrap());
        }
        if g.is_empty() && e.l > 6.2 {
            let k = round_even(e.l / 3.0).max(3.0) as i64;
            let k = k + (k % 2 == 0) as i64;
            g = (1..k).map(|i| e.l * i as f64 / k as f64).collect();
        }
        g.insert(0, 0.0);
        g.push(e.l);
        g
    }
    /// gold balcony front that ends a bay: arched below, gabled above
    #[allow(clippy::too_many_arguments)]
    fn crownbay(&mut self, w: &Wall, u0: f64, u1: f64, zt: f64, m: &str, rise: f64, k: f64) {
        let (c, l, f0, f1) = ((u0 + u1) / 2.0, u1 - u0, 0.10, -0.32);
        let lo = |t: f64| zt - 0.85 - rise + rise * (1.0 - (2.0 * t - 1.0).powi(2)).max(0.0).sqrt();
        let hi = |t: f64| zt + if (t - 0.5).abs() < 0.2 { 1.75 * k } else { 1.15 };
        let cuts: &[f64] = self.m.pick(&[0.0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1.0], &[0.0, 0.25, 0.75, 1.0], &[]);
        for q in cuts.windows(2) {
            let (t0, t1) = (q[0], q[1]);
            let (a, b, h) = (u0 + l * t0, u0 + l * t1, hi((t0 + t1) / 2.0));
            self.m.quad(m, w.p(a, f0, lo(t0)), w.p(b, f0, lo(t1)), w.p(b, f0, h), w.p(a, f0, h));
            // gold on gold, and the underside, tell only close up
            let trim = |g: &mut Mesh| g.quad("Gold", w.p(a, f0 + 0.04, lo(t0)), w.p(b, f0 + 0.04, lo(t1)), w.p(b, f0 + 0.04, lo(t1) + 0.3), w.p(a, f0 + 0.04, lo(t0) + 0.3));
            if m != "Gold" { trim(self.m) } else { self.m.close_up(trim) }
            self.m.close_up(|g| g.quad("Gold", w.p(a, -BACK, lo(t0)), w.p(b, -BACK, lo(t1)), w.p(b, f0, lo(t1)), w.p(a, f0, lo(t0))));
        }
        for (a, b, h) in [(0.0, 0.25, 1.15), (0.25, 0.75, 1.75 * k), (0.75, 1.0, 1.15)] {
            let (a, b) = (u0 + l * a, u0 + l * b);
            self.m.quad("Gold", w.p(a, f0, zt + h), w.p(b, f0, zt + h), w.p(b, f1, zt + h), w.p(a, f1, zt + h));
            if m != "Gold" { self.face(w, "Gold", a, b, f0 + 0.05, zt + h - 0.42, zt + h) }
        }
        self.face(w, m, u1, u0, f1, zt - 0.1, zt + 1.15);
        self.face(w, m, u1 - l * 0.25, u0 + l * 0.25, f1, zt + 1.15, zt + 1.75 * k);
        for (t, left) in [(0.25, true), (0.75, false)] {
            let x = u0 + l * t;
            let mut q = [w.p(x, f1, zt + 1.15), w.p(x, f0, zt + 1.15), w.p(x, f0, zt + 1.75 * k), w.p(x, f1, zt + 1.75 * k)];
            if !left { q.reverse() }
            self.m.poly("Gold", &q);
        }
        // three dark slots, so the front reads as pierced
        for k in [-1.0, 0.0, 1.0] {
            let (s, q) = (0.17 * l / 2.4, c + k * l * 0.27);
            let (a, b, e) = (q - s, q + s, f0 + 0.02);
            self.m.quad(if m == "Gold" { "Brick" } else { "Gold" }, w.p(a, e, zt - 0.35), w.p(b, e, zt - 0.35), w.p(b, e, zt + 0.75), w.p(a, e, zt + 0.75));
        }
    }
    // ------------------------------------------------------------------ the brick tiers
    fn tier(&mut self, tiers: &[Tier], ti: usize, tall: i64, pw: f64, kp: f64) {
        let (Tier { p, f0, f1 }, nxt) = (&tiers[ti], tiers.get(ti + 1).map(|t| &t.p));
        let (f0, f1, last) = (*f0, *f1, nxt.is_none());
        let (z0, z1, e) = (f0 as f64 * FL, f1 as f64 * FL, edges(p));
        let n = e.len();
        let tall = f0 >= tall;
        // one stone belt every eight floors or so, wrapped right round the piers
        let ng = if ti == 0 { round_even((f1 - f0) as f64 / 8.0).max(1.0) as i64 } else { 1 };
        let belt: Vec<i64> = (1..ng).map(|g| f0 + round_even((f1 - f0) as f64 * g as f64 / ng as f64) as i64).collect();
        let on = |q: V2| nxt.is_some_and(|r| onring(q, r));
        // a pier that goes on shows its lid only where the tier above turns a corner on it
        let bend = |q: V2| nxt.is_some_and(|r| r.iter().any(|c| (c[0] - q[0]).hypot(c[1] - q[1]) < 0.1));
        let far = self.m.l == 2;
        let lid = offset(p, if far { BACK + 0.1 } else { 0.28 }); // far off it stays behind the glass that runs on
        self.m.poly_uv("Pave", &lid.iter().map(|q| at(*q, z1)).collect::<Vec<_>>(), &lid, [0.0; 2]);
        let brick = Pier { m: "Brick", side: "Reveal", ed: "Edge", cap: None, shut: None };
        for (i, g) in e.iter().enumerate() {
            let (w, l, zn, diag) = (Wall::of(g), g.l, &e[(i + 1) % n], skew(g));
            let b = self.breaks(g, ti);
            // far off the balcony fronts of a wall run together into one band a stretch
            let mut runs: Vec<(f64, f64)> = vec![];
            if !far { self.glass(&w, "Glass", 0.21, l - 0.21, -BACK, z0, z1) } else if ti == 1 && !diag {} else {
                // far off the glass runs on with its piers into the tier above, in strips no wider than 16 m
                let (a, b) = if ti == 0 && !diag { let (p, q) = (tiers[1].p[i], tiers[1].p[i + 1]); (w.along(p), w.along(q)) } else { (0.21, l - 0.21) };
                let k = ((b - a) / 16.0).ceil();
                for t in 0..k as usize { self.glass(&w, "Glass", a + (b - a) * t as f64 / k, a + (b - a) * (t + 1) as f64 / k, -BACK, z0, if ti == 0 && !diag { tiers[1].f1 as f64 * FL } else { z1 }) }
                if ti == 0 && !diag { for (u, v) in [(0.21, a), (b, l - 0.21)] { self.glass(&w, "Glass", u, v, -BACK, z0, z1) } }
            }
            // what fills the bays between two windows is one strip a floor, right along the wall behind its piers (the script
            // cuts it bay by bay: the same picture for ten times the triangles)
            let (a, c) = (pw / 2.0, l - pw / 2.0);
            if !far && c - a >= 0.5 { for fl in f0..f1 {
                let z = fl as f64 * FL;
                if fl == f0 { self.slab(&w, "Spandrel", a, c, -BACK, -0.25, z, z + 1.0, Top) }
                else if belt.contains(&fl) { self.slab(&w, "Band", a, c, -BACK, 0.38, z - 0.35, z + 0.65, Under) }
                else { self.slab(&w, "Spandrel", a, c, -BACK, -0.40, z - 0.1, z + 0.55, Top) }
            } }
            for q in b.windows(2) {
                let (s0, s1) = (q[0] + pw / 2.0, q[1] - pw / 2.0);
                let open = !on(w.at((q[0] + q[1]) / 2.0, 0.0));
                if far {
                    if open { match runs.last_mut() { Some(r) if (r.1 - q[0]).abs() < 0.01 => r.1 = q[1], _ => runs.push((q[0], q[1])) } }
                    continue
                }
                if s1 - s0 < 0.5 { self.face(&w, "Brick", s0, s1, -0.1, z0, z1); continue }
                if s1 - s0 > 1.7 { // the bar between two windows; its top ends inside the parapet or under the bar of the next tier
                    let (a, b, z) = ((s0 + s1) / 2.0 - 0.17, (s0 + s1) / 2.0 + 0.17, z1 - if open { 0.9 } else { 0.0 });
                    self.face(&w, "Brick", a, b, -0.22, z0, z);
                    if self.m.near() { for (u, v, x) in [(b, -0.22, -BACK), (a, -BACK, -0.22)] { self.m.quad("Brick", w.p(u, v, z0), w.p(u, x, z0), w.p(u, x, z), w.p(u, v, z)) } }
                }
                if open { self.crownbay(&w, s0, s1, z1, if ti > 1 || diag { "Gold" } else { "Brick" }, if tall || diag { (s1 - s0) / 2.0 } else { 0.9 }, if diag { 1.5 } else { 1.0 }) }
            }
            for (u0, u1) in runs {
                let (m, z, t) = (if diag { "Crest" } else if ti > 1 { "Crest3" } else { "Crest2" }, z1 - 1.0, z1 + if diag { 1.9 } else { 1.4 });
                let o = PO + 0.08; // before the piers: up here the gold runs over them too
                self.face(&w, m, u0, u1, o, z, t);
                self.m.quad(m, w.p(u0, o, t), w.p(u1, o, t), w.p(u1, -0.7, z1), w.p(u0, -0.7, z1)); // its top and its back
            }
            if far { for fl in &belt {
                let z = *fl as f64 * FL;
                let (p, q) = (offset(p, -PO - 0.07), (z - 0.35, z + 0.65));
                self.m.quad("Band", at(p[i], q.0), at(p[(i + 1) % n], q.0), at(p[(i + 1) % n], q.1), at(p[i], q.1));
                self.m.quad("Band", at(p[i], q.1), at(p[(i + 1) % n], q.1), w.p(l, -0.4, q.1), w.p(0.0, -0.4, q.1));
            } }
            // the piers that stand on a tier below are drawn there in one length
            let along = |q: V2, t: &Tier| edges(&t.p).iter().any(|g| { let (x, y) = (q[0] - g.a[0], q[1] - g.a[1]); let u = x * g.d[0] + y * g.d[1]; 0.1 < u && u < g.l - 0.1 && (x * g.o[0] + y * g.o[1]).abs() < 0.06 });
            let below = |q: V2| far && ti > 0 && along(q, &tiers[ti - 1]) && along(q, &tiers[ti]);
            let t = ti as f64;
            for &u in &b[1..b.len() - 1] {
                let go = on(w.at(u, 0.0));
                let zt = if go { z1 } else { z1 + 1.9 };
                let q = w.at(u, 0.0);
                if !below(q) {
                    let (zt, roof) = if go && far {
                        let t = tiers[ti..].iter().take_while(|t| along(q, t)).last().unwrap_or(&tiers[ti]);
                        let z = t.f1 as f64 * FL;
                        if t.f1 == f1 { (z, None) } else { (z + 1.9, Some(z)) }
                    } else { (zt, (!go).then_some(z1)) };
                    // the bars and bands between the piers go far off: the piers take their share of the wall
                    self.pier(&w, u, z0, zt, pw + if far { 0.45 } else { 0.0 }, if go { BACK } else { 0.5 }, PO, Pier { cap: (go && !far && bend(q)).then_some("Brick"), shut: roof, ..brick })
                }
                if !go {
                    self.pinnacle(w.at(u, 0.0), g.o, zt, if last { 2.7 } else { 2.3 + 0.45 * t } * kp, (0.86 + 0.04 * t) * kp, pw);
                    self.tongue(&w, u, PO + 0.03, zt, 2.2 + 0.2 * t);
                }
                if !far { for fl in &belt { let z = *fl as f64 * FL; self.pier(&w, u, z - 0.35, z + 0.65, pw + 0.14, 0.1, PO + 0.07, one("Band", true)) } }
            }
            let c = Corner::of(g, zn);
            let go = on(c.v);
            let zt = if go { z1 } else { z1 + 2.6 };
            self.cornerpier(&c, z0, zt, pw / 2.0 + if far { 0.25 } else { 0.0 }, if go { BACK } else { 0.5 }, PO, Pier { cap: (self.m.l == 1).then_some("Brick"), shut: (!go).then_some(z1), ..brick });
            if !go {
                let k = c.out();
                self.pinnacle([c.v[0] + k[0] * 0.05, c.v[1] + k[1] * 0.05], if (g.o[0] * zn.o[0] + g.o[1] * zn.o[1]).abs() > 0.1 { k } else { g.o }, zt, if last { 5.0 } else { 4.8 } * kp, 1.15 * kp, 0.0);
                self.tongue(&w, l - 0.1, PO + 0.03, zt, 4.2);
                self.tongue(&Wall { a: c.v, d: zn.d, o: zn.o }, 0.1, PO + 0.03, zt, 4.2);
            }
            if !far { for fl in &belt { let z = *fl as f64 * FL; self.cornerpier(&c, z - 0.35, z + 0.65, pw / 2.0 + 0.07, 0.1, PO + 0.07, one("Band", true)) } }
        }
    }
    // ------------------------------------------------------------------ small things: planting, urns, lamps
    fn lathe(&mut self, m: &str, p: V2, z: f64, prof: &[V2], n: usize, cap: bool) {
        for q in prof.windows(2) { self.m.loft(m, &ngon(p[0], p[1], q[0][0], n, 0.5), &ngon(p[0], p[1], q[1][0], n, 0.5), z + q[0][1], z + q[1][1]) }
        let l = prof[prof.len() - 1];
        if cap { let q: Vec<V3> = ngon(p[0], p[1], l[0], n, 0.5).iter().map(|q| at(*q, z + l[1])).collect(); self.m.poly(m, &q) }
    }
    fn bush(&mut self, p: V2, z: f64, r: f64, h: f64) {
        let j = self.rnd.uniform(0.9, 1.1);
        let form = [[r * 0.55, 0.0], [r * j, h * 0.33], [r * 0.86 * j, h * 0.68], [r * 0.3, h]];
        match self.m.l {
            0 => { let l = std::mem::replace(&mut self.m.fine, true); self.lathe("Leaf", p, z, &form[..2], 7, false); self.m.fine = l; self.lathe("Leaf", p, z, &form[1..], 7, true) } // its foot stands in the hedge
            1 => self.lathe("Leaf", p, z, &[[r * 1.04, h * 0.07], [r * 0.5 * j, h * 0.95]], 4, true), // it stands on its bed and fills its urn
            _ => {}
        }
    }
    fn urn(&mut self, p: V2, z: f64, k: f64) {
        let form = [[0.42, 0.0], [0.42, 0.22], [0.2, 0.3], [0.2, 0.42], [0.55, 0.85], [0.6, 0.95]].map(|q| [q[0] * k, q[1] * k]);
        match self.m.l {
            0 => {
                let l = std::mem::replace(&mut self.m.fine, true); // foot and stem, under its own rim and behind the parapet
                self.lathe("Stone", p, z, &form[..5], 8, false);
                self.m.fine = l;
                self.lathe("Stone", p, z, &form[4..], 8, true)
            }
            1 => self.lathe("Stone", p, z, &[[0.38 * k, 0.0], [0.62 * k, 0.95 * k]], 4, false),
            _ => {}
        }
        self.bush(p, z + self.m.pick(0.88, 0.82, 0.88) * k, 0.56 * k, k)
    }
    /// raised stone bed with a clipped hedge
    fn bed(&mut self, p: &[V2], z: f64) {
        if self.m.l == 2 { let q: Vec<V3> = p.iter().map(|q| at(*q, z + 0.9)).collect(); return self.m.poly("Green", &q) }
        if self.m.l == 1 { return self.m.prism("Stone", p, z, z + 0.8, Some("Green"), None) }
        self.m.prism("Stone", p, z, z + 0.55, Some("Stone"), None);
        self.m.prism("Green", &offset(p, 0.13), z + 0.55, z + 0.55 + 0.42, Some("Green"), None)
    }
    /// bronze lantern with warm glass, square to o
    fn lamp(&mut self, p: V2, o: V2, z: f64, h: f64, w: f64) {
        let d = [-o[1], o[0]];
        let ring = |k: f64| -> Vec<V2> { [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)].iter().map(|(x, y)| [p[0] - d[0] * x * k / 2.0 + o[0] * y * k / 2.0, p[1] - d[1] * x * k / 2.0 + o[1] * y * k / 2.0]).collect() };
        let parts: [(&str, &[V2]); 3] = [("Bronze", &[[w * 0.35, 0.0], [w, h * 0.14], [w, h * 0.2]]), ("Glow", &[[w * 0.8, h * 0.2], [w * 0.8, h * 0.72]]), ("Bronze", &[[w * 1.12, h * 0.72], [w * 1.12, h * 0.78], [w * 0.3, h * 0.95], [0.04, h * 1.15]])];
        if self.m.l == 2 { return }
        if self.m.l == 1 { let q = ring(w * 0.9); return self.m.prism("Glow", &q, z + h * 0.1, z + h * 0.85, Some("Bronze"), None) }
        for (m, l) in parts {
            let (a, b) = (l[0], l[l.len() - 1]);
            let (lo, hi): (Vec<V3>, Vec<V3>) = (ring(a[0]).iter().rev().map(|q| at(*q, z + a[1])).collect(), ring(b[0]).iter().map(|q| at(*q, z + b[1])).collect());
            self.m.poly("Bronze", &lo);
            self.m.poly("Bronze", &hi);
            for q in l.windows(2) { self.m.loft(m, &ring(q[0][0]), &ring(q[1][0]), z + q[0][1], z + q[1][1]) }
        }
    }
    // ------------------------------------------------------------------ the two great doors
    /// black stone frontispiece three floors tall: arch in three orders, bronze doors, canopy, steps, lanterns, gold crest
    fn portal(&mut self, wl: &Wall, u0: f64, u1: f64) {
        let (c, w, flr, sp, zc, f) = ((u0 + u1) / 2.0, u1 - u0, 0.45, 7.2, self.zb + 1.5, 0.36);
        let r = (w * 0.335).min(3.3);
        // where the four buttresses stand, and how high the black goes
        let b = [u0 + 0.5, c - (w / 2.0 - 0.5) * 0.36, c + (w / 2.0 - 0.5) * 0.36, u1 - 0.5];
        if self.m.l == 2 {
            self.slab(wl, "Black", u0, u1, -0.45, 0.5, 0.0, zc, Ends);
            self.face(wl, "Gold", u0, u1, 0.6, zc - 0.9, zc + 1.4);
            let (top, foot) = (zc + 1.4, self.zb + 0.9); // its crest slopes back to the terrace
            self.m.quad("Gold", wl.p(u0, 0.6, top), wl.p(u1, 0.6, top), wl.p(u1, -0.4, foot), wl.p(u0, -0.4, foot));
            let (s, t) = (u0 - 0.04, u1 + 0.04); // clear of the ends of the black
            self.m.poly("Gold", &[wl.p(s, -0.4, foot), wl.p(s, 0.6, foot), wl.p(s, 0.6, top)]);
            self.m.poly("Gold", &[wl.p(t, 0.6, foot), wl.p(t, -0.4, foot), wl.p(t, 0.6, top)]);
            // the arch as it looks from above: a gold ring, bronze within it, the lit window, the edge of the canopy, the steps
            for (m, q, o) in [("Gold", r + 0.36, 0.56), ("Bronze", r - 0.12, 0.62)] {
                let ring: Vec<V3> = [(-1.0, -9.0), (1.0, -9.0), (1.0, 0.0), (0.71, 0.71), (0.0, 1.0), (-0.71, 0.71), (-1.0, 0.0)].iter().map(|(x, y)| wl.p(c + q * x, o, (sp + q * y).max(0.0))).collect();
                self.m.poly(m, &ring);
            }
            self.face(wl, "Lamp3", c - r * 0.72, c + r * 0.72, 0.68, 4.2, sp + 0.3);
            self.face(wl, "Gold", c - r * 0.8, c + r * 0.8, 0.68, 3.0, 3.5);
            self.face(wl, "Pave", c - r, c + r, 0.68, 0.0, 2.0);
            // the slit windows in their gold frames and the relief between them
            let z = sp + r + 0.8;
            if zc - 1.75 - z > 0.6 { for x in [-(w / 2.0 - 0.5) * 0.68, 0.0, (w / 2.0 - 0.5) * 0.68] { self.face(wl, "Crest", c + x - 0.65, c + x + 0.65, 0.56, z, zc - 1.75) } }
            for (u, w) in b.into_iter().zip([1.0, 0.66, 0.66, 1.0]) { self.pinnacle(wl.at(u, 0.24), wl.o, zc + 0.9, 1.0 + 2.4 * w, w, w) }
            return;
        }
        self.arch(wl, "Black", u0, u1, 0.0, zc, Arch { o0: c - r, o1: c + r, spring: sp, rise: r, w: f, depth: 0.75, seg: 16, sill: Some(flr), rev: "Black", trim: Some("Gold"), tw: 0.36 });
        let r2 = r - 0.5;
        self.arch(wl, "Black", c - r - 0.05, c + r + 0.05, flr, sp + r + 0.1, Arch { o0: c - r2, o1: c + r2, spring: sp, rise: r2, w: f - 0.75, depth: 0.65, seg: 16, sill: Some(flr + 0.01), rev: "Bronze", trim: Some("Bronze"), tw: 0.26 });
        let g = f - 1.4;
        self.glass(wl, "Glow", c - r2 - 0.05, c + r2 + 0.05, g, 4.6, sp + r2 + 0.1);
        self.glass(wl, "Lobby", c - r2 - 0.05, c + r2 + 0.05, g, flr, 4.6);
        self.m.quad("Pave", wl.p(c - r, f, flr + 0.02), wl.p(c + r, f, flr + 0.02), wl.p(c + r, g, flr + 0.02), wl.p(c - r, g, flr + 0.02));
        // tracery: tall bronze bars, stopped on the arch
        for q in -3i32..4 {
            let (x, big) = (q as f64 * r2 * 0.27, q % 2 != 0);
            let k = if big { 0.1 } else { 0.05 };
            self.slab(wl, "Bronze", c + x - k, c + x + k, g, g + if big { 0.3 } else { 0.15 }, 4.6, sp + (r2 * r2 - x * x).max(0.0).sqrt() + 0.02, Ends)
        }
        for z in [6.0, 7.6] { self.slab(wl, "Bronze", c - r2, c + r2, g, g + 0.18, z, z + 0.16, Under) }
        // four pairs of doors in bronze frames
        for q in 0..4 {
            let a = c - r2 + q as f64 * r2 / 2.0;
            let b = a + r2 / 2.0;
            let h = (a + b) / 2.0;
            self.slab(wl, "Bronze", a - 0.09, a + 0.09, g, g + 0.3, flr, 3.5, Ends);
            self.slab(wl, "Bronze", h - 0.05, h + 0.05, g, g + 0.16, flr, 3.5, Ends);
            self.slab(wl, "Bronze", a, b, g, g + 0.14, flr, flr + 0.35, Top);
            for s in [-1.0, 1.0] { self.slab(wl, "Gold", h + s * 0.16 - 0.03, h + s * 0.16 + 0.03, g + 0.16, g + 0.24, 1.2, 2.2, All) }
        }
        self.slab(wl, "Bronze", c - r2, c + r2, g, g + 0.34, 3.5, 4.6, Under);
        // canopy with a gold edge, hung from the reveal
        let cw = r2 - 0.05;
        self.slab(wl, "Bronze", c - cw, c + cw, g, f + 0.6, 3.75, 3.95, All);
        self.slab(wl, "Gold", c - cw - 0.06, c + cw + 0.06, f + 0.6, f + 0.63, 3.68, 4.12, Top);
        self.slab(wl, "Gold", c - cw, c + cw, f + 0.38, f + 0.6, 3.95, 4.12, Ends);
        if self.m.near() { self.m.quad("Gold", wl.p(c + cw + 0.06, f + 0.6, 3.68), wl.p(c - cw - 0.06, f + 0.6, 3.68), wl.p(c - cw - 0.06, f + 0.6, 4.12), wl.p(c + cw + 0.06, f + 0.6, 4.12)) }
        for q in 0..5 { let x = c - cw + 0.1 + (2.0 * cw - 0.2) * q as f64 / 4.0; self.slab(wl, "Gold", x - 0.05, x + 0.05, g + 0.35, f + 0.38, 3.95, 4.03, Ends) }
        for q in 0..2 { let q = q as f64; self.slab(wl, "Pave", c - r - 0.1, c + r + 0.1, f - 0.02, f + 0.62 - q * 0.3, 0.0, 0.15 * (q + 1.0), Ends) }
        // returns, top and back of the block
        self.m.quad("Black", wl.p(u0, -0.4, 0.0), wl.p(u0, f, 0.0), wl.p(u0, f, zc), wl.p(u0, -0.4, zc));
        self.m.quad("Black", wl.p(u1, f, 0.0), wl.p(u1, -0.4, 0.0), wl.p(u1, -0.4, zc), wl.p(u1, f, zc));
        self.m.quad("Black", wl.p(u0, f, zc), wl.p(u1, f, zc), wl.p(u1, -0.2, zc), wl.p(u0, -0.2, zc));
        self.m.quad("Black", wl.p(u1, -0.2, self.zb), wl.p(u0, -0.2, self.zb), wl.p(u0, -0.2, zc), wl.p(u1, -0.2, zc));
        // over the arch: a stepped gold relief between two slit windows
        let zz = sp + r + 0.85;
        for q in -2i32..3 { let (q, k) = (q as f64, q.abs() as f64); self.slab(wl, "Gold", c + q * 0.36 - 0.11, c + q * 0.36 + 0.11, f, f + 0.2 - 0.04 * k, zz, zc - 1.75 - k * 0.42, All) }
        self.slab(wl, "Gold", c - 1.05, c + 1.05, f, f + 0.24, zz - 0.28, zz - 0.06, All);
        for t in [-1.0, 1.0] {
            let x = c + t * (w / 2.0 - 0.5) * 0.68;
            self.slab(wl, "Gold", x - 0.62, x + 0.62, f, f + 0.1, zz - 0.1, zc - 1.75, All);
            self.glass(wl, "Glass", x - 0.45, x + 0.45, f + 0.13, zz + 0.1, zc - 1.95);
            self.slab(wl, "Bronze", x - 0.05, x + 0.05, f + 0.1, f + 0.18, zz + 0.1, zc - 1.95, Ends);
        }
        // four buttresses, gold finials and a pierced gold crest between them
        for (q, &u) in b.iter().enumerate() {
            let e = q == 0 || q == 3;
            let (k, o) = if e { (0.45, 0.66) } else { (0.3, 0.58) };
            self.slab(wl, "Black", u - k, u + k, -0.15, o, if e { 0.0 } else { sp + r + 0.5 }, zc + 0.9, if e { Ends } else { All });
            if e {
                self.slab(wl, "Black", u - 0.55, u + 0.55, 0.3, 0.8, 0.0, 1.1, Ends);
                self.slab(wl, "Gold", u - 0.5, u + 0.5, f, 0.75, 1.1, 1.22, Ends);
                self.lamp(wl.at(u, 0.86), wl.o, 3.3, 1.5, 0.42);
                self.slab(wl, "Bronze", u - 0.06, u + 0.06, 0.6, 0.8, 3.2, 3.32, All);
            }
            self.pinnacle(wl.at(u, 0.24), wl.o, zc + 0.9, if e { 3.4 } else { 2.6 }, if e { 0.9 } else { 0.66 }, 2.0 * k);
            self.tongue(wl, u, o + 0.03, zc + 0.9, if e { 2.4 } else { 1.6 });
        }
        let front = Wall { a: wl.at(0.0, 0.3), ..*wl };
        for q in b.windows(2) { self.crownbay(&front, q[0] + 0.3, q[1] - 0.3, zc, "Gold", 0.35, 1.0) }
    }
    // ------------------------------------------------------------------ stone base with its arcade
    fn base(&mut self, br: &[V2]) {
        let (e, zb, a1, pw) = (edges(br), self.zb, 8.0, 1.25);
        let far = self.m.l == 2;
        if far { self.m.prism("Stone", &offset(br, -0.12), 0.0, zb + 0.95, Some("Stone"), None) }
        else { self.m.poly_uv("Pave", &offset(br, 0.2).iter().map(|q| at(*q, zb)).collect::<Vec<_>>(), br, [0.0; 2]) }
        for (i, g) in e.iter().enumerate() {
            let (wl, l) = (Wall::of(g), g.l);
            let nb = if skew(g) { 1 } else if g.d[0].abs() > 0.5 { self.nx } else { self.ny };
            let (b, front, mid) = (l / nb as f64, i == 0 || i == 2, (nb - 1) / 2);
            // the three bays the great door takes
            let door = |u: f64| front && (mid as f64 - 1.0) * b < u && u < (mid as f64 + 2.0) * b;
            let (d0, d1) = ((mid as f64 - 1.0) * b, (mid as f64 + 2.0) * b);
            if far {
                for q in 0..nb {
                    let (a, c) = (q as f64 * b + pw / 2.0, (q + 1) as f64 * b - pw / 2.0);
                    if door((a + c) / 2.0) { continue }
                    // the arcade in the mean colour of its glass and its shaded jambs, and as much of the upper windows as shows past theirs
                    let (u, h) = ((a + c) / 2.0, (c - a) / 2.0 * if skew(g) { 1.15 } else { 1.0 });
                    self.face(&wl, "Arcade", u - h, u + h, 0.2, 0.3, 6.0);
                    self.glass(&wl, "Glass", u - h * 0.6, u + h * 0.6, 0.2, a1 + 1.4, zb - 2.4);
                }
                if front { self.portal(&wl, d0, d1) }
                continue;
            }
            for (a, c) in if front { vec![(0.0, d0), (d1, l)] } else { vec![(0.0, l)] } {
                if c - a < 1.0 { continue } // three bays: the door takes them all (the script turns this glass inside out)
                self.glass(&wl, "Lobby", a.max(0.5), c.min(l - 0.5), -1.25, 0.0, a1);
                self.glass(&wl, "Glass", a.max(0.3), c.min(l - 0.3), -0.75, a1, zb - 1.2);
            }
            for q in 0..nb {
                let (u0, u1) = (q as f64 * b, (q + 1) as f64 * b);
                let c = (u0 + u1) / 2.0;
                if door(c) { continue }
                let (o0, o1) = (u0 + pw / 2.0, u1 - pw / 2.0);
                self.arch(&wl, "Stone", u0, u1, 0.0, a1, Arch { o0, o1, spring: 5.4, rise: (b - pw) / 2.0, w: 0.0, depth: 1.2, seg: 8, sill: None, rev: "Stone", trim: Some("Bronze"), tw: 0.16 });
                self.slab(&wl, "Bronze", o0, o1, -1.25, -1.0, 3.5, 4.1, Top);
                self.slab(&wl, "Stone", o0, o1, -1.25, -0.7, 0.0, 0.6, Top);
                self.slab(&wl, "Bronze", c - 0.09, c + 0.09, -1.25, -1.05, 0.6, 5.4 + (b - pw) / 2.0, Ends);
                self.arch(&wl, "Stone", u0, u1, a1, zb - 1.2, Arch { o0: o0 + 0.1, o1: o1 - 0.1, spring: zb - 2.55, rise: 0.5, w: 0.0, depth: 0.7, seg: 4, sill: Some(a1 + 0.9), rev: "Stone", trim: None, tw: 0.3 });
                self.slab(&wl, "Stone", c - 0.2, c + 0.2, -0.75, -0.2, a1 + 0.9, zb - 1.9, Ends);
                self.slab(&wl, "Stone", o0 - 0.12, o1 + 0.12, -0.1, 0.14, a1 + 0.64, a1 + 0.95, All);
            }
            for q in 1..nb {
                if front && (q as f64 - mid as f64 - 0.5).abs() < 1.0 { continue }
                let u = q as f64 * b;
                self.slab(&wl, "Stone", u - 0.38, u + 0.38, 0.0, 0.28, 0.0, zb - 1.2, Ends);
                self.slab(&wl, "Black", u - pw / 2.0 - 0.07, u + pw / 2.0 + 0.07, -1.2, 0.36, 0.0, 0.95, Ends);
                self.slab(&wl, "Stone", u - pw / 2.0 - 0.09, u + pw / 2.0 + 0.09, -0.4, 0.37, 5.12, 5.42, All);
            }
            let c = Corner::of(g, &e[(i + 1) % e.len()]);
            self.cornerpier(&c, 0.0, 0.95, pw / 2.0 + 0.07, 1.0, 0.14, one("Black", true));
            self.cornerpier(&c, 5.12, 5.42, pw / 2.0 + 0.09, 0.4, 0.12, one("Stone", true));
            // frieze
            for q in 0..nb * 2 {
                let u = (q as f64 + 0.5) * b / 2.0;
                if !door(u) { self.slab(&wl, "Gold", u - 0.42, u + 0.42, 0.1, 0.2, zb - 1.02, zb - 0.55, Ends) }
            }
            if front { self.portal(&wl, d0, d1) }
        }
    }
    /// a moulding round the ring; with doors it stops against the two frontispieces
    #[allow(clippy::too_many_arguments)]
    fn course(&mut self, p: &[V2], w0: f64, w1: f64, z0: f64, z1: f64, inner: bool, under: bool, doors: bool) {
        if self.m.l == 2 { return }
        let (a, b, n, m) = (offset(p, -w1), offset(p, -w0), p.len(), "Stone");
        for (i, e) in edges(p).iter().enumerate() {
            let (w, j) = (Wall::of(e), (i + 1) % n);
            let nb = if i == 0 { self.nx } else { self.ny };
            let (q, k) = (e.l / nb as f64, ((nb - 1) / 2) as f64);
            let (s, t) = ((k - 1.0) * q, (k + 2.0) * q);
            let parts = if doors && (i == 0 || i == 2) { vec![(a[i], w.at(s, w1), b[i], w.at(s, w0)), (w.at(t, w1), a[j], w.at(t, w0), b[j])] } else { vec![(a[i], a[j], b[i], b[j])] };
            for (a, b, c, e) in parts {
                self.m.quad(m, at(a, z0), at(b, z0), at(b, z1), at(a, z1));
                self.m.quad(m, at(a, z1), at(b, z1), at(e, z1), at(c, z1));
                if under && self.m.near() { self.m.quad(m, at(c, z0), at(e, z0), at(b, z0), at(a, z0)) }
                if inner { self.m.quad(m, at(e, z0), at(c, z0), at(c, z1), at(e, z1)) }
            }
        }
    }
    // ------------------------------------------------------------------ gold lantern
    #[allow(clippy::too_many_arguments)]
    fn lantern(&mut self, p: &[V2], z0: f64, h: f64, per: f64, pw: f64, kl: f64) {
        let (e, out, z1, far, shell) = (edges(p), 0.35, z0 + h, self.m.l == 2, offset(p, -0.14));
        for (i, g) in e.iter().enumerate() {
            let (w, l) = (Wall::of(g), g.l);
            let nb = round_even(l / per).max(1.0) as usize;
            let b = l / nb as f64;
            let r = (b - pw) / 2.0;
            let rise = r.min(h - 1.8); // a low lantern presses its round heads flat
            // far off the windows lie flat on a gold wall: a strip of light on a strip of bronze
            if far { let (a, b) = (shell[i], shell[(i + 1) % shell.len()]); self.m.quad("Crest3", at(a, z0), at(b, z0), at(b, z1 + 0.7), at(a, z1 + 0.7)) } else { self.glass(&w, self.m.pick("Lamp", "Lamp2", "Lamp2"), 0.27, l - 0.27, -0.6, z0, z1) }
            for q in 0..nb {
                let (u0, u1) = (q as f64 * b, (q + 1) as f64 * b);
                let (o0, o1) = (u0 + pw / 2.0, u1 - pw / 2.0);
                if far {
                    let (c, s, t) = ((o0 + o1) / 2.0, z0 + 0.8, z1 - 1.0 - rise * 0.25);
                    let e = ((t - s) * 0.2).min(0.3);
                    self.face(&w, "Bronze", o0, o1, 0.26, s, t);
                    self.glass(&w, "Lamp2", c - r * 0.4, c + r * 0.4, 0.3, s + e, t - e);
                    if q > 0 { self.pinnacle(w.at(u0, 0.0), g.o, z1 + 0.5, 2.3 * kl, 0.8 * kl, pw) }
                    continue;
                }
                // (its piers stand right before the strips of wall beside the windows: those are left out)
                self.arch(&w, "Gold", o0, o1, z0, z1, Arch { o0, o1, spring: z1 - 1.0 - rise, rise, w: 0.0, depth: 0.6, seg: 8, sill: Some(z0 + 0.8), rev: "Bronze", trim: None, tw: 0.3 });
                for t in [-1.0, 0.0, 1.0] { let u = (q as f64 + 0.5) * b + t * r * 0.5; self.slab(&w, "Bronze", u - 0.06, u + 0.06, -0.6, -0.36, z0 + 0.8, z1 - 1.0 - rise + rise * (1.0 - 0.25 * t * t).sqrt(), Bar) }
                let k = round_even((h - 1.8) / 1.5);
                for t in 1..=k.max(0.0) as i64 { let z = z0 + 0.8 + t as f64 * (h - 1.8 - rise) / k; self.slab(&w, "Bronze", o0, o1, -0.6, -0.42, z - 0.06, z + 0.06, Top) }
                if q > 0 {
                    self.pier(&w, u0, z0, z1 + 0.5, pw, 0.0, out, one("Gold", false));
                    self.pinnacle(w.at(u0, 0.0), g.o, z1 + 0.5, 2.3 * kl, 0.8 * kl, pw);
                }
            }
            let c = Corner::of(g, &e[(i + 1) % e.len()]);
            let k = c.out();
            if !far { self.cornerpier(&c, z0, z1 + 1.0, 0.4, 0.0, out, one("Gold", false)) }
            self.pinnacle([c.v[0] - k[0] * 0.05, c.v[1] - k[1] * 0.05], k, z1 + 1.0, 3.3 * kl, 0.95 * kl, 0.0);
            if far { continue }
            self.slab(&w, "Gold", 0.0, l, -0.3, 0.14, z1 - 0.1, z1 + 0.7, Top);
            self.m.quad("Gold", w.p(l, -0.3, z1), w.p(0.0, -0.3, z1), w.p(0.0, -0.3, z1 + 0.7), w.p(l, -0.3, z1 + 0.7));
        }
        let lid: Vec<V3> = offset(p, if far { -0.14 } else { 0.25 }).iter().map(|q| at(*q, if far { z1 + 0.7 } else { z1 })).collect();
        self.m.poly("Old", &lid);
    }
    fn rib(&mut self, a: V2, b: V2, za: f64, zb: f64, k: f64) {
        let o = norm([a[0] + b[0], a[1] + b[1], 0.0]);
        if !self.m.near() { // a ridge that sits on the roof with both its feet: no sky below it
            if self.m.l == 2 || k < 1.0 { return }
            let (p, q) = (at(a, za), at(b, zb));
            let r = mul(norm(cross(sub(q, p), o)), 0.16);
            let n = norm(cross(r, sub(q, p)));
            let (up, l, r) = (mul(n, 0.14), sub(mul(n, -0.08), r), sub(r, mul(n, 0.08)));
            self.m.quad("Gold", add(p, l), add(p, up), add(q, up), add(q, l));
            return self.m.quad("Gold", add(p, up), add(p, r), add(q, r), add(q, up));
        }
        self.m.sweep("Gold", &[at(a, za), at(b, zb)], &[[-0.13, -0.1], [0.13, -0.1], [0.13, 0.13], [-0.13, 0.13]].map(|q| [q[0] * k, q[1] * k]), &[o, o], true, None)
    }
    /// the roof over the lantern: two slopes of old gold with a gallery between them, ribs, seams and dormers
    fn spire(&mut self, x: f64, y: f64, z: f64, hl: f64) {
        let (rr, s, c) = (hl * 0.30, 0.62, x.min(y) * 0.55);
        let (k0, k1, k2) = (octa(x, y, c, c), octa(x * s, y * s, c * s, c * s), octa(0.35 + ((x - y) * 0.45).max(0.0), 0.35 + ((y - x) * 0.45).max(0.0), 0.2, 0.2));
        let (zr, zt) = (z + rr * 0.42, z + rr);
        if self.m.l == 2 { // far off the ring of dormers is one low drum
            let (k, t) = (0.886, z + rr * 0.312 + 0.4);
            let kd = octa(x * k, y * k, c * k, c * k);
            self.m.loft("Old", &kd, &kd, z, t);
            self.m.loft("Old", &kd, &k1, t, zr + 0.3);
            self.m.loft("Old", &k1, &k2, zr + 0.3, zt)
        } else { self.m.loft("Old", &k0, &k1, z, zr); self.m.loft("Old", &k1, &k2, zr + 0.3, zt) }
        self.m.poly("Gold", &k2.iter().map(|q| at(*q, zt)).collect::<Vec<_>>());
        if self.m.l == 2 { return self.pinnacle([0.0, 0.0], [0.0, -1.0], zt - 0.1, hl * 0.28, 0.8, 0.0) }
        let (kc, ke) = (offset(&k1, -0.12), offset(&k1, 0.05));
        self.m.loft("Gold", &kc, &kc, zr - 0.05, zr + 0.3);
        self.m.loft("Gold", &kc, &ke, zr + 0.3, zr + 0.3);
        self.m.loft("Gold", &ke, &kc, zr - 0.05, zr - 0.05);
        for (i, g) in edges(&k0).iter().enumerate() {
            let j = (i + 1) % 8;
            let (a, b, e, f) = (k0[i], k0[j], k1[j], k1[i]);
            self.rib(a, f, z, zr, 1.0);
            self.rib(f, k2[i], zr + 0.3, zt, 1.0);
            let nd = round_even(g.l / 2.6).max(1.0);
            for q in 1..nd as usize { let t = q as f64 / nd; self.rib(lerp2(f, e, t), lerp2(k2[i], k2[j], t), zr + 0.3, zt, 0.6) }
            for q in 0..nd as usize {
                let t = (q as f64 + 0.5) / nd;
                let (w, hh, zb) = ((g.l / nd * 0.62).min(1.15), rr * 0.27, z + rr * 0.42 * 0.10);
                let wl = Wall { a: lerp2(lerp2(a, b, t), lerp2(f, e, t), 0.30), d: g.d, o: g.o };
                let (h, zh, zg) = (w / 2.0 + 0.08, zb + hh, zb + hh + w * 0.7);
                self.slab(&wl, "Gold", -w / 2.0, w / 2.0, -1.3, 0.0, zb, zh, Ends);
                self.glass(&wl, "Lamp", -w * 0.28, w * 0.28, 0.03, zb + 0.15, zh - 0.05);
                self.m.poly("Gold", &[wl.p(-h, 0.02, zh), wl.p(h, 0.02, zh), wl.p(0.0, 0.02, zg)]);
                self.m.quad("Gold", wl.p(h, 0.02, zh), wl.p(h, -1.4, zh), wl.p(0.0, -1.4, zg), wl.p(0.0, 0.02, zg));
                self.m.quad("Gold", wl.p(-h, -1.4, zh), wl.p(-h, 0.02, zh), wl.p(0.0, 0.02, zg), wl.p(0.0, -1.4, zg));
            }
        }
        self.pinnacle([0.0, 0.0], [0.0, -1.0], zt - 0.1, hl * 0.28, 0.8, 0.0);
    }
    // ------------------------------------------------------------------ terraces: clipped hedges behind the parapet, urns
    /// p = parapet ring, r = foot of the next tier; the same corners, so each side of the terrace is a strip
    fn terrace(&mut self, p: &[V2], r: &[V2], z: f64) {
        let n = p.len();
        for i in 0..n {
            let (a, b, a1, b1) = (p[i], p[(i + 1) % n], r[i], r[(i + 1) % n]);
            let l = (b[0] - a[0]).hypot(b[1] - a[1]);
            let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
            let o = [d[1], -d[0]];
            let dep = (a[0] - a1[0]) * o[0] + (a[1] - a1[1]) * o[1];
            if dep < 1.2 { continue }
            // where the upper wall sits along this side
            let (s0, s1) = ((a1[0] - a[0]) * d[0] + (a1[1] - a[1]) * d[1], (b1[0] - a[0]) * d[0] + (b1[1] - a[1]) * d[1]);
            let g = |u: f64, t: f64| [a[0] + d[0] * u - o[0] * t, a[1] + d[1] * u - o[1] * t];
            let (lo, hi) = (|t: f64| s0 * t / dep, |t: f64| l + (s1 - l) * t / dep);
            let (t0, t1) = (0.62, if dep > 3.0 { 1.6 } else { (dep - 0.95).min(1.35) });
            if t1 - t0 < 0.3 { continue }
            let m = if dep < 3.0 { 1.0 } else { 0.9 };
            let k = round_even((hi(t1) - lo(t1)) / 6.5).max(1.0);
            let (u0, u1, h) = (lo(t0).max(lo(t1)) + m, hi(t0).min(hi(t1)) - m, (t0 + t1) / 2.0);
            if u1 - u0 < 1.0 { continue }
            let w = (u1 - u0 - (k - 1.0) * 1.3) / k;
            for q in 0..k as usize {
                let u = u0 + q as f64 * (w + 1.3);
                self.bed(&[g(u, t0), g(u + w, t0), g(u + w, t1), g(u, t1)], z);
                let nb = round_even(w / 2.2).max(1.0) as usize;
                for e in 0..nb { self.bush(g(u + w * (e as f64 + 0.5) / nb as f64, h), z + 0.7, if t1 < 1.5 { 0.42 } else { 0.55 }, 1.25) }
                if q + 1 < k as usize { self.urn(g(u + w + 0.65, h), z, 0.8) }
            }
            if dep > 3.0 {
                let nb = round_even((s1 - s0) / 3.6).max(2.0) as usize;
                for e in 0..nb { self.urn(g(s0 + (s1 - s0) * (e as f64 + 0.5) / nb as f64, dep - 1.15), z, 0.95) }
            }
        }
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, n) = (lot.w, lot.d, lot.floors as i64);
    m.soft.push("Leaf".into());
    let big = w.min(d) > 32.0;
    // shaft face and its chamfer: one tall corner bay
    let (x, y, ch) = (w / 2.0 - 1.0, d / 2.0 - 1.0, if big { 3.5 } else { 2.8 });
    let odd = |l: f64| { let n = round_even(l / 3.35).max(3.0); (if n % 2.0 != 0.0 { n } else if l / (n + 1.0) > 2.7 { n + 1.0 } else { n - 1.0 }) as usize };
    let (nx, ny) = (odd(2.0 * (x - ch)), odd(2.0 * (y - ch)));
    let (px, py) = (2.0 * (x - ch) / nx as f64, 2.0 * (y - ch) / ny as f64);
    let line = |n: usize, p: f64| -> Vec<f64> { (0..(n + 1) / 2).map(|i| (i as f64 + 0.5) * p).collect() };
    let (cx, cy) = (line(nx, px), line(ny, py));
    // short towers step back sooner, so the lantern keeps its height
    let steps = if n >= 36 { [0.565, 0.715, 0.83, 0.925] } else { [0.5, 0.655, 0.77, 0.87] }.map(|t| round_even(n as f64 * t) as i64);
    let kp = if n >= 36 { 1.0 } else { 0.84 };
    // every tier is the same chamfered rectangle: first the corner bays stop, then the fronts step in, then only the crown is left
    let (x2, y2) = (cx[cx.len() - 1], cy[cy.len() - 1]);
    let (ax, ay) = (cx[cx.len() - 2], cy[cy.len() - 2]);
    let mut tiers = vec![
        Tier { p: octa(x, y, ch, ch), f0: BF, f1: steps[0] },
        Tier { p: octa(x, y, x - ax, y - ay), f0: steps[0], f1: steps[1] },
        Tier { p: octa(x2, y2, x2 - ax, y2 - ay), f0: steps[1], f1: steps[2] },
    ];
    if big {
        tiers.push(Tier { p: octa(x2 - 3.0, y2 - 3.0, 3.0, 3.0), f0: steps[2], f1: steps[3] - 1 });
        tiers.push(Tier { p: octa(x2 - 6.0, y2 - 6.0, 2.6, 2.6), f0: steps[3] - 1, f1: steps[3] + 2 });
    } else { tiers.push(Tier { p: octa(x2 - 2.0, y2 - 2.0, 2.0, 2.0), f0: steps[2], f1: steps[3] }) }
    let mut g = G { m, h: n as f64 * FL, rnd: Rand::new(7), cx, cy, nx, ny, zb: BF as f64 * FL };
    for ti in 0..tiers.len() { g.tier(&tiers, ti, steps[2], if big { 1.1 } else { 1.02 }, kp) }
    let br = octa(w / 2.0 - 0.4, d / 2.0 - 0.4, ch + 0.25, ch + 0.25);
    g.base(&br);
    let zb = g.zb;
    g.course(&br, -0.05, 0.2, 8.0 - 0.22, 8.0 + 0.22, false, true, true);
    g.course(&br, -0.05, 0.12, zb - 1.2, zb - 0.35, false, true, true);
    g.course(&br, -0.6, 0.5, zb - 0.35, zb + 0.12, false, true, true);
    g.course(&br, -0.4, -0.05, zb + 0.1, zb + 0.95, true, false, true);
    // the lantern: two octagons and a roof
    let top = &tiers[tiers.len() - 1];
    let zl = top.f1 as f64 * FL;
    // a walk of 1.75 m round it; on lots under 20 m the walk gives way first, or the upper lantern would have no walls left
    let reach = |k: usize| { let r = top.p.iter().map(|q| q[k]).fold(f64::MIN, f64::max); r - cl(r - 2.4, 0.8, 1.75) };
    // never much longer than wide (the script holds it to that on deep lots only, and on wide ones turns its ends inside out)
    let (xl, yl) = (reach(0), reach(1));
    let (xl, yl) = (xl.min(yl * 1.75), yl.min(xl * 1.75));
    let hl = if big { g.h * 0.092 } else if n >= 36 { g.h * 1.05 - zl } else { (g.h * 1.05 - zl).min(16.5) };
    let kl = (hl / 19.0).min(1.15).max(0.72);
    let (h1, h2) = (hl * 0.52, hl * 0.24);
    // an octagon cut by its shorter side
    let eight = |by: f64| { let (x, y) = (xl - by, yl - by); octa(x, y, x.min(y) * 0.55, x.min(y) * 0.55) };
    let foot = eight(0.0);
    g.lantern(&foot, zl, h1, 2.5, 0.7, kl);
    g.lantern(&eight(1.5), zl + h1, h2, 2.0, 0.6, kl);
    g.spire(xl - 2.0, yl - 2.0, zl + h1 + h2, hl);
    for t in tiers.windows(2) { g.terrace(&t[0].p, &t[1].p, t[0].f1 as f64 * FL) }
    g.terrace(&top.p, &foot, zl);
    // pavement to the lot line, a tree at each cut corner
    let lot = rect(-w / 2.0, -d / 2.0, w / 2.0, d / 2.0);
    if g.m.near() { g.m.prism("Pave", &lot, 0.0, 0.05, Some("Pave"), None) } else { g.m.poly_uv("Pave", &lot.iter().map(|q| at(*q, 0.05)).collect::<Vec<_>>(), &lot, [0.0; 2]) }
    for sx in [-1.0, 1.0] { for sy in [-1.0, 1.0] {
        let p = [sx * (w / 2.0 - 0.95), sy * (d / 2.0 - 0.95)];
        let near: &[V2] = &[[0.4, 0.0], [0.95, 0.35], [1.2, 0.95], [1.1, 1.55], [0.7, 2.1], [0.15, 2.4]];
        let form = g.m.pick(near, &[[0.6, 0.05], [1.2, 0.95], [0.95, 1.85], [0.2, 2.4]], &[[0.45, -2.1], [1.2, 1.9]]); // far off it stands on the ground without its trunk
        if g.m.mid() { g.lathe("Stone", p, 0.05, &[[0.8, 0.0], [0.8, 0.6]], g.m.pick(8, 6, 4), true) }
        if g.m.mid() { g.lathe("Bronze", p, 0.6, &[[0.14, 0.0], [0.1, 1.9]], g.m.pick(6, 3, 3), false) }
        g.lathe("Leaf", p, 2.2, form, g.m.pick(10, 7, 4), true);
    } }
    // on a long lot the roof runs on past both ends of the lantern: room for a rooftop there, clear of hedges and urns
    let (rx, ry) = (top.p[2][0], top.p[4][1]);
    let side = if big { 0.9 } else { 0.8 };
    let trays: Vec<Tray> = if ry > rx { [-1.0, 1.0].map(|s: f64| (rx - side, s * (yl + 2.0), s * (ry - 2.7))).iter().map(|(x, a, b)| Tray { x0: -x, y0: a.min(*b), x1: *x, y1: a.max(*b), z: zl }).collect() }
        else { [1.0, -1.0].map(|s: f64| (ry - side, s * (xl + 2.0), s * (rx - 2.7))).iter().map(|(y, a, b)| Tray { x0: a.min(*b), y0: -y, x1: a.max(*b), y1: *y, z: zl }).collect() };
    let trays = if (rx.max(ry) - 2.7) - (xl.max(yl) + 2.0) > 4.5 { trays } else { vec![] };
    let floors = |t: &Tier| area(&t.p) * (t.f1 - t.f0) as f64;
    Info { area: area(&br) * BF as f64 + tiers.iter().map(floors).sum::<f64>() + area(&foot) * h1 / FL, trays, ..Default::default() }
}
