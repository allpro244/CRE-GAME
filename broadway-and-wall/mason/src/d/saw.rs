//! SAWTOOTH WORKS, after Albert Kahn's daylight factories (Ford, Richmond, California 1931): a low hall whose roof is
//! the design. Sawtooth, bow roofs or a long lantern, all standing on the same brick pier grid; before them loading
//! docks, a market, or offices.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Board, Info, Lot};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// how deep the openings sit in the wall
const DEEP: f64 = 0.40;
/// pier width on the street
const PW: f64 = 0.84;
/// how far the piers stand over the coping
const UP: f64 = 0.5;
const Z: V3 = [0.0, 0.0, 1.0];

/// A local frame for walls and roof slopes: u along, v up the face, h out of it.
#[derive(Clone, Copy)]
struct Pl { o: V3, x: V3, y: V3, z: V3 }
impl Pl {
    fn new(o: V3, x: V3, y: V3) -> Pl { let (x, y) = (norm(x), norm(y)); Pl { o, x, y, z: cross(x, y) } }
    fn p(&self, u: f64, v: f64, h: f64) -> V3 { [0, 1, 2].map(|i| self.o[i] + self.x[i] * u + self.y[i] * v + self.z[i] * h) }
}
fn south(y: f64) -> Pl { Pl::new([0.0, y, 0.0], [1.0, 0.0, 0.0], Z) }
fn north(y: f64) -> Pl { Pl::new([0.0, y, 0.0], [-1.0, 0.0, 0.0], Z) }
fn east(x: f64) -> Pl { Pl::new([x, 0.0, 0.0], [0.0, 1.0, 0.0], Z) }
fn west(x: f64) -> Pl { Pl::new([x, 0.0, 0.0], [0.0, -1.0, 0.0], Z) }

/// the head of an opening: level, or a line of points
#[derive(Clone)]
enum Top { Z(f64), L(Vec<V2>) }
#[derive(Clone)]
struct Op { a: f64, b: f64, z: f64, top: Top }
impl Op {
    fn new(a: f64, b: f64, z: f64, t: f64) -> Op { Op { a, b, z, top: Top::Z(t) } }
    fn t(&self, u: f64) -> f64 { match &self.top { Top::Z(z) => *z, Top::L(p) => on(p, u) } }
}
/// what fills an opening
#[derive(Clone, Copy, PartialEq)]
enum Fill { Sash { rows: usize, vent: bool }, Door, Shop { doors: bool }, Stall, Portal { side: f64 }, Top { n: usize, bar: Option<f64> } }
/// what stands in one bay of the street front
#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind { Gate, Shop, Dock, Door, Sash }

/// the height of a profile at u
fn on(prof: &[V2], u: f64) -> f64 {
    if u <= prof[0][0] { return prof[0][1] } // (a hair before its start is still its start)
    for w in prof.windows(2) { let (a, b) = (w[0], w[1]); if a[0] - 1e-6 <= u && u <= b[0] + 1e-6 { return a[1] + (b[1] - a[1]) * (u - a[0]) / (b[0] - a[0]).max(1e-6) } }
    prof[prof.len() - 1][1]
}
fn flip(p: &[V2]) -> Vec<V2> { p.iter().rev().map(|q| [-q[0], q[1]]).collect() }
fn arc(a: f64, b: f64, base: f64, rise: f64, k: usize) -> Vec<V2> {
    let c = (b - a) / 2.0;
    let rise = rise.min(c); // (never more than half round)
    let q = (c * c + rise * rise) / (2.0 * rise);
    let t = (c / q).min(1.0).asin();
    (0..=k).map(|i| { let s = -t + 2.0 * t * i as f64 / k as f64; [(a + b) / 2.0 + q * s.sin(), base + rise - q + q * s.cos()] }).collect()
}
fn ring(x: f64, y: f64, z: f64, r: f64, n: usize, t: f64) -> Vec<V3> { (0..n).map(|i| { let a = 2.0 * PI * i as f64 / n as f64 + t; [x + a.cos() * r, y + a.sin() * r, z] }).collect() }
fn round(x: f64) -> usize { round_even(x).max(0.0) as usize }
fn has(s: &str, c: char) -> bool { s.contains(c) }

struct B<'a> { m: &'a mut Mesh, r: Rand, h: f64, low: f64, one: bool, doors: Vec<V2>, boards: Vec<Board> }
impl B<'_> {
    // ------------------------------------------------------------ faces and boxes in a local frame
    /// a face; the top may slope from v1 to v2, the bottom from v0 to v3
    #[allow(clippy::too_many_arguments)]
    fn q4(&mut self, pl: &Pl, m: &str, u0: f64, u1: f64, v0: f64, v1: f64, h: f64, v2: f64, v3: f64) {
        let p = [[u0, v0], [u1, v3], [u1, v2], [u0, v1]];
        let p: Vec<V2> = if (v1 - v0).abs() < 1e-4 { p[..3].to_vec() } else if (v2 - v3).abs() < 1e-4 { vec![p[0], p[1], p[3]] } else { p.to_vec() };
        let q: Vec<V3> = p.iter().map(|a| pl.p(a[0], a[1], h)).collect();
        self.m.poly_uv(m, &q, &p, [0.0; 2]);
    }
    #[allow(clippy::too_many_arguments)]
    fn q(&mut self, pl: &Pl, m: &str, u0: f64, u1: f64, v0: f64, v1: f64, h: f64) { self.q4(pl, m, u0, u1, v0, v1, h, v1, v0) }
    /// n lights of glass; the measures keep the game's own floor line and mullions under ours
    #[allow(clippy::too_many_arguments)]
    fn glass(&mut self, pl: &Pl, u0: f64, u1: f64, v0: f64, v1: f64, h: f64, n: usize, m: &str) {
        let k = 1.5 * n as f64;
        self.m.quad_uv(m, pl.p(u0, v0, h), pl.p(u1, v0, h), pl.p(u1, v1, h), pl.p(u0, v1, h), [[0.0, 0.8], [k, 0.8], [k, 3.5], [0.0, 3.5]], [k, self.h + 4.0]);
    }
    /// `skip`: f front, b back, l r t d (down)
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, pl: &Pl, m: &str, u0: f64, u1: f64, v0: f64, v1: f64, h0: f64, h1: f64, skip: &str) {
        let mut s = [(u1 - u0).abs(), (v1 - v0).abs(), (h1 - h0).abs()];
        s.sort_by(|a, b| a.partial_cmp(b).unwrap());
        if s[1] < THIN[self.m.l as usize] { return }
        let was = self.m.fine;
        self.m.fine = was || (self.m.l == 0 && s[1] < FINE);
        let c = |u, v, h| pl.p(u, v, h);
        if !has(skip, 'f') { self.q(pl, m, u0, u1, v0, v1, h1) }
        if !has(skip, 'b') { self.m.quad(m, c(u1, v0, h0), c(u0, v0, h0), c(u0, v1, h0), c(u1, v1, h0)) }
        if !has(skip, 'l') { self.m.quad(m, c(u0, v0, h0), c(u0, v0, h1), c(u0, v1, h1), c(u0, v1, h0)) }
        if !has(skip, 'r') { self.m.quad(m, c(u1, v0, h1), c(u1, v0, h0), c(u1, v1, h0), c(u1, v1, h1)) }
        if !has(skip, 't') { self.m.quad(m, c(u0, v1, h1), c(u1, v1, h1), c(u1, v1, h0), c(u0, v1, h0)) }
        if !has(skip, 'd') { self.m.quad(m, c(u0, v0, h0), c(u1, v0, h0), c(u1, v0, h1), c(u0, v0, h1)) }
        self.m.fine = was;
    }
    #[allow(clippy::too_many_arguments)]
    fn bo(&mut self, m: &str, x0: f64, y0: f64, z0: f64, x1: f64, y1: f64, z1: f64, skip: &str) { self.m.bx(m, x0, y0, z0, x1, y1, z1, skip) }
    /// A coping along a profile: `pts` is its top line, t its depth. From afar it has no underside.
    #[allow(clippy::too_many_arguments)]
    fn ribbon(&mut self, pl: &Pl, m: &str, pts: &[V2], t: f64, h0: f64, h1: f64) {
        let (n, near) = (pts.len(), self.m.near());
        let inn: Vec<V2> = (0..n).map(|i| {
            let (a, b, c) = (pts[i.saturating_sub(1)], pts[i], pts[(i + 1).min(n - 1)]);
            let mut k: Vec<V2> = vec![];
            for (p, q) in [(a, b), (b, c)] { let l = (q[0] - p[0]).hypot(q[1] - p[1]); if l > 1e-6 { k.push([(q[1] - p[1]) / l, -(q[0] - p[0]) / l]) } }
            if k.len() == 1 { k.push(k[0]) }
            let d = 1.0 + k[0][0] * k[1][0] + k[0][1] * k[1][1];
            [b[0] + (k[0][0] + k[1][0]) / d * t, b[1] + (k[0][1] + k[1][1]) / d * t]
        }).collect();
        let at = |p: V2, h: f64| pl.p(p[0], p[1], h);
        for i in 0..n - 1 {
            let (a, b, c, d) = (pts[i], pts[i + 1], inn[i + 1], inn[i]);
            self.m.quad(m, at(d, h1), at(c, h1), at(b, h1), at(a, h1));
            self.m.quad(m, at(a, h1), at(b, h1), at(b, h0), at(a, h0));
            self.m.quad(m, at(c, h0), at(d, h0), at(a, h0), at(b, h0));
            if near { self.m.quad(m, at(d, h0), at(c, h0), at(c, h1), at(d, h1)) }
        }
        if !near { return }
        let (a, d) = (pts[0], inn[0]);
        self.m.quad(m, at(d, h0), at(d, h1), at(a, h1), at(a, h0));
        let (a, d) = (pts[n - 1], inn[n - 1]);
        self.m.quad(m, at(d, h1), at(d, h0), at(a, h0), at(a, h1));
    }
    /// The bars of a window as seen from afar, flat: each in its place at the middle level; at the far one a few level
    /// bands with their share of the glass. nv upright bars wv wide, nh level ones wh high, h how far out.
    #[allow(clippy::too_many_arguments)]
    fn bars(&mut self, pl: &Pl, m: &str, a: f64, c: f64, z0: f64, z1: f64, h: f64, (nv, wv): (usize, f64), (nh, wh): (usize, f64)) {
        let (w, t) = (c - a, z1 - z0);
        if self.m.mid() {
            let at = |i: usize, n: usize, l: f64, e: f64| if n == 1 { l / 2.0 } else { (l * i as f64 / (n - 1) as f64).max(e).min(l - e) };
            for i in 0..nv { let u = a + at(i, nv, w, wv / 2.0); self.q(pl, m, u - wv / 2.0, u + wv / 2.0, z0, z1, h) }
            for i in 0..nh { let z = z0 + at(i, nh, t, wh / 2.0); self.q(pl, m, a, c, z - wh / 2.0, z + wh / 2.0, h + 0.04) }
        } else {
            let s = 1.0 - (1.0 - nv as f64 * wv / w).max(0.0) * (1.0 - nh as f64 * wh / t).max(0.0);
            let k = round(t / 1.15).max(1);
            let e = s * t / k as f64 / 2.0;
            for i in 0..k { let z = z0 + t * (i as f64 + 0.5) / k as f64; self.q(pl, m, a, c, z - e, z + e, h) }
        }
    }
    /// how far out a filling lies: at the far level a wall has no holes, so its windows and doors lie on it
    fn dep(&self, h: f64) -> f64 { if self.m.mid() { h } else { 0.05 } }
    /// a blank board for a name, its face h out of the wall
    #[allow(clippy::too_many_arguments)]
    fn board(&mut self, pl: &Pl, uc: f64, zc: f64, w: f64, t: f64, h: f64) {
        if w < 1.6 || t < 0.35 { return }
        self.q(pl, "Sign", uc - w / 2.0, uc + w / 2.0, zc - t / 2.0, zc + t / 2.0, h);
        let p = pl.p(uc, zc, h);
        self.boards.push(Board { x: p[0], y: p[1], z: p[2], face: pl.z[1].atan2(pl.z[0]), w, h: t });
    }
    /// the middle of a threshold on the wall line
    fn door_at(&mut self, pl: &Pl, u: f64) { let p = pl.p(u, 0.0, 0.0); self.doors.push([p[0], p[1]]) }
    /// A wall under a profile, with holes and their reveals; `back` is where its rear face starts, if it has one.
    #[allow(clippy::too_many_arguments)]
    fn wall(&mut self, pl: &Pl, u0: f64, u1: f64, prof: &[V2], ops: &[Op], z0: f64, back: Option<f64>) {
        let ops = if self.m.mid() { ops } else { &[] }; // from afar the openings lie on the wall
        let mut cut = vec![u0, u1];
        cut.extend(prof.iter().map(|p| p[0]));
        for o in ops { match &o.top { Top::Z(_) => cut.extend([o.a, o.b]), Top::L(p) => cut.extend(p.iter().map(|p| p[0])) } }
        cut.retain(|c| u0 - 1e-4 <= *c && *c <= u1 + 1e-4);
        cut.iter_mut().for_each(|c| *c = round_even(*c * 1e4) / 1e4);
        cut.sort_by(|a, b| a.partial_cmp(b).unwrap());
        cut.dedup();
        for w in cut.windows(2) {
            let (a, b) = (w[0], w[1]);
            if b - a < 1e-3 { continue }
            let c = (a + b) / 2.0;
            let (mut za, mut zb) = (z0, z0);
            let mut here: Vec<&Op> = ops.iter().filter(|o| o.a < c && c < o.b).collect();
            here.sort_by(|a, b| a.z.partial_cmp(&b.z).unwrap());
            for o in here {
                if o.z - za > 1e-3 || o.z - zb > 1e-3 { self.q4(pl, "Wall", a, b, za, o.z, 0.0, o.z, zb) }
                za = o.t(a);
                zb = o.t(b);
                if self.m.near() { self.m.quad("Wall", pl.p(a, za, -DEEP), pl.p(b, zb, -DEEP), pl.p(b, zb, 0.0), pl.p(a, za, 0.0)) }
            }
            let (ta, tb) = (on(prof, a + 1e-5), on(prof, b - 1e-5));
            self.q4(pl, "Wall", a, b, za, ta, 0.0, tb, zb);
            if let Some(k) = back { self.m.quad("Wall", pl.p(b, k, -0.42), pl.p(a, k, -0.42), pl.p(a, ta, -0.42), pl.p(b, tb, -0.42)) }
        }
        for o in ops {
            let (a, b, z) = (o.a, o.b, o.z);
            let (ta, tb) = (o.t(a), o.t(b));
            self.m.quad("Wall", pl.p(a, z, 0.0), pl.p(a, z, -DEEP), pl.p(a, ta, -DEEP), pl.p(a, ta, 0.0));
            self.m.quad("Wall", pl.p(b, z, -DEEP), pl.p(b, z, 0.0), pl.p(b, tb, 0.0), pl.p(b, tb, -DEEP));
            if z > 0.15 { let k = if self.m.near() { "b" } else { "blrd" }; self.bx(pl, "Trim", a - 0.12, b + 0.12, z - 0.16, z + 0.02, -DEEP, 0.12, k) }
        }
    }
    // ------------------------------------------------------------ what fills a hole
    fn sash(&mut self, pl: &Pl, o: &Op, n: Option<usize>, rows: usize, vent: bool) {
        let (a, c, z0, z1) = (o.a, o.b, o.z, o.t(o.a));
        let (b, h) = (0.09, -0.32);
        let n = n.unwrap_or_else(|| round((c - a) / 0.95).max(2));
        self.glass(pl, a, c, z0, z1, self.dep(h), n, "Glass");
        if !self.m.mid() && rows == 1 { return self.q(pl, "Frame", a, c, z0, z0 + 0.55, 0.11) } // (the offices: each floor draws its own line)
        if !self.m.near() { let d = self.dep(h) + 0.06; let k = if self.m.mid() { 1.0 } else if pl.z[1] < -0.5 { 1.05 } else { 1.22 }; self.bars(pl, "Frame", a, c, z0, z1, d, (n + 1, if self.m.mid() { if rows > 1 { 0.155 } else { 0.125 } } else { 0.115 * k }), (rows + 1, self.m.pick(0.11, if rows > 1 { 0.27 } else { 0.21 }, 0.11 * k)));
            if !self.m.mid() && rows > 1 { self.q(pl, "Trim", a - 0.12, c + 0.12, z0 - 0.40, z0, 0.10) } // its sill
            return }
        for i in 0..=n {
            let k = b * if i == 0 || i == n { 1.5 } else { 0.8 };
            let u = (a + (c - a) * i as f64 / n as f64).max(a + k / 2.0).min(c - k / 2.0);
            self.bx(pl, "Frame", u - k / 2.0, u + k / 2.0, z0, z1, h, h + 0.10, "btd");
        }
        for i in 0..=rows {
            let z = (z0 + (z1 - z0) * i as f64 / rows as f64).max(z0 + b / 2.0).min(z1 - b / 2.0);
            self.bx(pl, "Frame", a, c, z - b / 2.0, z + b / 2.0, h, h + 0.08, "blr");
        }
        if vent && n > 2 { // one panel tilted open
            let i = (n / 2).saturating_sub(1).max(1);
            let w = (c - a) / n as f64 * if n > 4 { 2.0 } else { 1.0 };
            let u = a + (c - a) * i as f64 / n as f64;
            let r = if rows > 2 { 1 } else { rows - 1 } as f64;
            let q = (z1 - z0) / rows as f64;
            let (za, zb, f) = (z0 + q * r + 0.04, z0 + q * (r + 1.0) - 0.04, h + 0.13);
            let t = Pl::new(pl.p(u, za, f + 0.34), pl.x, sub(pl.p(u, zb, f), pl.p(u, za, f + 0.34)));
            let l = (zb - za).hypot(0.34);
            self.bx(&t, "Frame", 0.02, w - 0.02, 0.0, l, -0.05, 0.0, "");
            self.glass(&t, 0.1, w - 0.1, 0.08, l - 0.08, 0.02, 2, "Glass");
        }
    }
    /// a window under a sloping or round head
    fn topsash(&mut self, pl: &Pl, o: &Op, n: usize, bar: Option<f64>) {
        let Top::L(t) = &o.top else { return };
        let (a, c, z0) = (o.a, o.b, o.z);
        let (b, h, edge) = (0.12, self.dep(-0.26), 0.16);
        for w in t.windows(2) {
            let (p, q) = (w[0], w[1]);
            let mut f = vec![pl.p(p[0], z0, h), pl.p(q[0], z0, h)];
            let mut uv = vec![[0.1, 1.0], [1.3, 1.0]];
            if q[1] > z0 + 0.01 { f.push(pl.p(q[0], q[1], h)); uv.push([1.3, 3.0]) }
            if p[1] > z0 + 0.01 { f.push(pl.p(p[0], p[1], h)); uv.push([0.1, 3.0]) }
            self.m.poly_uv("Glass", &f, &uv, [9.0, self.h + 4.0]);
        }
        if !self.m.near() { // its bars flat
            if !self.m.mid() { // level bands as far as the head lets them run: upright ones beat against the pixels
                let hi = t.iter().fold(z0, |m, q| m.max(q[1]));
                let r = round((hi - z0) / 1.15).max(1);
                let (d, e) = ((hi - z0) / r as f64, (hi - z0) / r as f64 * 0.36 / 2.0);
                for i in 0..r {
                    let z = z0 + d * (i as f64 + 0.5);
                    let us: Vec<f64> = (0..=48).map(|i| a + (c - a) * i as f64 / 48.0).filter(|u| on(t, *u) >= z + e).collect();
                    if us.len() > 1 { self.q(pl, "Frame", us[0], us[us.len() - 1], z - e, z + e, h + 0.06) }
                }
                return;
            }
            let k = n - 1;
            let w = b * 1.15;
            for i in 0..k {
                let u = a + (c - a) * (i as f64 + 1.0) / n as f64;
                let (ta, tb) = (on(t, u - w / 2.0), on(t, u + w / 2.0));
                if ta.min(tb) > z0 + 0.3 { self.q4(pl, "Frame", u - w / 2.0, u + w / 2.0, z0, ta, h + 0.06, tb, z0) }
            }
            let e = [t[0], t[t.len() - 1]];
            for w in t.windows(2) { let (p, q) = (w[0], w[1]); let f = |z: f64| (z - edge * 1.1).max(z0); self.q4(pl, "Frame", p[0], q[0], f(p[1]), p[1], h + 0.10, q[1], f(q[1])) }
            self.q(pl, "Frame", e[0][0], e[1][0], z0, z0 + edge, h + 0.10);
            if let Some(z) = bar { self.q(pl, "Frame", a, c, z - 0.08, z + 0.08, h + 0.10) }
            return;
        }
        for i in 1..n {
            let u = a + (c - a) * i as f64 / n as f64;
            let t = on(t, u);
            if t > z0 + 0.2 { self.bx(pl, "Frame", u - b / 2.0, u + b / 2.0, z0, t, h, h + 0.10, "btd") }
        }
        self.ribbon(pl, "Frame", t, edge, h, h + 0.14);
        self.bx(pl, "Frame", a, c, z0, z0 + edge, h, h + 0.14, "blr");
        if let Some(z) = bar { self.bx(pl, "Frame", a, c, z - 0.08, z + 0.08, h, h + 0.13, "blr") }
    }
    /// a sectional door with a row of lights
    fn rollup(&mut self, pl: &Pl, o: &Op) {
        let (a, c, z0, z1) = (o.a, o.b, o.z, o.t(o.a));
        let h = self.dep(-0.22);
        self.q(pl, "Door", a, c, z0, z1, h);
        if !self.m.near() { // its row of lights as one strip, its frame flat
            if self.m.mid() {
                let (s, k) = ((z1 - z0) / round((z1 - z0) / 0.62).max(4) as f64, round((c - a) / 0.9).max(3) as f64);
                let z = z0 + 2.5 * s;
                self.q(pl, "Dark", a + 0.4, c - 0.4, z - 0.16 * k * 0.54 / (c - a - 0.8), z + 0.16 * k * 0.54 / (c - a - 0.8), h + 0.05);
                for u in [a + 0.08, c - 0.08] { self.q(pl, "Frame", u - 0.09, u + 0.09, z0, z1, h + 0.16) }
                self.q(pl, "Frame", a, c, z1 - 0.24, z1, h + 0.18);
            } else { self.q(pl, "Frame", a, c, z1 - 0.42, z1, h + 0.05); let z = z0 + (z1 - z0) * 0.5; self.q(pl, "Dark", a + 0.2, c - 0.2, z - 0.2, z + 0.2, h + 0.05); }
            return;
        }
        let n = round((z1 - z0) / 0.62).max(4);
        let s = (z1 - z0) / n as f64;
        for i in 0..n { let z = z0 + i as f64 * s; self.bx(pl, "Door", a + 0.16, c - 0.16, z + 0.07, z + s - 0.05, h, h + 0.07, "b") }
        let z = z0 + (n - 2).min(2) as f64 * s;
        let k = round((c - a) / 0.9).max(3);
        for j in 0..k { let u = a + 0.3 + (c - a - 0.6) * (j as f64 + 0.5) / k as f64; self.bx(pl, "Dark", u - 0.27, u + 0.27, z + 0.13, z + s - 0.11, h, h + 0.085, "b") }
        for u in [a + 0.08, c - 0.08] { self.bx(pl, "Frame", u - 0.08, u + 0.08, z0, z1, h, h + 0.16, "bd") }
        self.bx(pl, "Frame", a, c, z1 - 0.24, z1, h, h + 0.18, "b");
    }
    /// a pair of solid coloured door frames round their glass, centred on u
    fn leaves(&mut self, pl: &Pl, u: f64, z0: f64, zt: f64, h: f64, w: f64) {
        for s in [-1.0, 1.0] {
            let (p, q) = { let (a, b) = (u + s * 0.02, u + s * w); (a.min(b), a.max(b)) };
            for (x0, x1) in [(p, p + 0.15), (q - 0.15, q)] { self.bx(pl, "Door", x0, x1, z0, zt, h, h + 0.16, "bd") }
            for (y0, y1) in [(z0, z0 + 0.34), (zt - 0.17, zt)] { self.bx(pl, "Door", p + 0.15, q - 0.15, y0, y1, h, h + 0.15, "blr") }
            let e = u + s * 0.22;
            self.bx(pl, "Trim", e - 0.03, e + 0.03, z0 + 0.85, z0 + 1.55, h + 0.12, h + 0.24, "b");
        }
    }
    /// a shop window on a coloured stall riser, with or without its door
    fn shop(&mut self, pl: &Pl, o: &Op, doors: bool) {
        let (a, c, z0, z1) = (o.a, o.b, o.z, o.t(o.a));
        let (h, dw) = (self.dep(-0.30), 1.0);
        let zt = (z1 - 0.35).min(2.42);
        let uc = if c - a < 3.4 { (a + c) / 2.0 } else { a + 1.45 };
        let doors = doors && c - a > 2.3;
        if doors { self.door_at(pl, uc) }
        self.glass(pl, a, c, z0, z1, h, round((c - a) / 1.05).max(3), "Glass");
        if !self.m.near() { // stall riser, bars and door, flat
            self.bars(pl, "Frame", a, c, z0 + 0.7, z1, h + 0.06, (round((c - a) / 1.25) + 1, 0.12), (2, 0.14));
            self.q(pl, "Canopy", a, c, z0, 0.66, h + 0.2);
            if doors && self.m.mid() { self.q(pl, "Door", uc - 0.45, uc + 0.45, z0, zt, h + 0.24) }
            return;
        }
        let sp = if doors { vec![(a, uc - dw), (uc + dw, c)] } else { vec![(a, c)] };
        for (p, q) in sp {
            if q - p < 0.12 { continue }
            let k = round((q - p) / 1.25).max(1);
            self.bx(pl, "Canopy", p, q, z0 - 0.02, 0.62, h, h + 0.2, "b");
            self.bx(pl, "Trim", p, q, 0.62, 0.72, h, h + 0.28, "b");
            for i in 0..=k { let u = (p + (q - p) * i as f64 / k as f64).max(p + 0.05).min(q - 0.05); self.bx(pl, "Frame", u - 0.05, u + 0.05, 0.72, z1, h, h + 0.12, "btd") }
        }
        for (z, k) in [(zt + 0.06, 0.12), (z1 - 0.07, 0.14)] { self.bx(pl, "Frame", a, c, z - k / 2.0, z + k / 2.0, h, h + 0.13, "blr") }
        if doors { self.leaves(pl, uc, z0, zt, h, dw) }
    }
    /// an open market stall: a lit room behind the wall line, counter, crates and stocked shelves
    fn stall(&mut self, pl: &Pl, o: &Op) {
        let (a, c, z1) = (o.a, o.b, o.t(o.a));
        let (e, w, g) = (1.45, c - a, -DEEP);
        let p = |u, v, h| pl.p(u, v, h);
        if !self.m.mid() { self.q(pl, "Room", a, c, 0.78, z1, 0.05); self.q(pl, "Canopy", a, c, 0.0, 0.78, 0.05); return }
        self.m.quad("Glow", p(a, 0.06, -e), p(c, 0.06, -e), p(c, z1, -e), p(a, z1, -e));
        self.m.quad("Glow", p(a, 0.06, g), p(a, 0.06, -e), p(a, z1, -e), p(a, z1, g));
        self.m.quad("Glow", p(c, 0.06, -e), p(c, 0.06, g), p(c, z1, g), p(c, z1, -e));
        self.m.quad("Glow", p(a, z1, -e), p(c, z1, -e), p(c, z1, g), p(a, z1, g));
        self.bx(pl, "Canopy", a, c, 0.02, 0.78, -0.62, -0.12, "bdlr");
        self.bx(pl, "Wood", a, c, 0.78, 0.88, -0.72, 0.10, "blr");
        self.bx(pl, "Canopy", a, c, z1 - 0.30, z1, -0.34, -0.06, "bt");
        if !self.m.near() { for (m, z, t, h) in [("Goods", 0.88, 0.2, -0.1), ("Wood", 1.42, 0.3, 0.3 - e), ("Goods", 2.02, 0.3, 0.3 - e)] { self.q(pl, m, a, c, z, z + t, h) } return }
        let goods = ["Goods", "Cloth", "Wood", "Leafy"];
        let k = round(w / 0.72).max(2);
        let s = w / k as f64;
        for i in 0..k { let u = a + s * i as f64; self.bx(pl, goods[i % 4], u + 0.07, u + s - 0.07, 0.88, 1.06 + 0.07 * (i % 3) as f64, -0.62, -0.08, "bd") }
        for (z, mut j) in [(1.42, 14usize), (2.02, 20)] {
            self.bx(pl, "Wood", a, c, z, z + 0.07, -e, -e + 0.36, "blr");
            let mut u = a + 0.12;
            while u < c - 0.4 {
                let q = 0.30 + 0.14 * (j % 3) as f64;
                self.bx(pl, goods[(j * 3 + 1) % 4], u, (u + q).min(c - 0.1), z + 0.07, z + 0.27 + 0.09 * (j % 2) as f64, -e, -e + 0.28, "bd");
                u += q + 0.14;
                j += 1;
            }
        }
    }

    /// The front door: a lit recess behind a pale stone surround, solid coloured doors, two lamps, a canopy that carries
    /// a blank board for the name.
    fn portal(&mut self, pl: &Pl, o: &Op, out: f64, side: f64) {
        let (a, c, z0, z1) = (o.a, o.b, o.z, o.t(o.a));
        let (uc, g, deep) = ((a + c) / 2.0, -DEEP, 1.2);
        let e = -deep;
        let p = |u, v, h| pl.p(u, v, h);
        let w = ((c - a) / 2.0 - 0.12).min(1.0);
        let zt = (z1 - 0.2).min(2.32);
        self.door_at(pl, uc);
        self.doors.rotate_right(1); // the main door leads the list
        if self.m.mid() {
            self.m.quad("Glow", p(a, 0.06, g), p(a, 0.06, e), p(a, z1, e), p(a, z1, g));
            self.m.quad("Glow", p(c, 0.06, e), p(c, 0.06, g), p(c, z1, g), p(c, z1, e));
            self.m.quad("Glow", p(a, z1, e), p(c, z1, e), p(c, z1, g), p(a, z1, g));
            self.glass(pl, a, c, z0, z1, e + 0.02, round(c - a).max(2), "Glass");
            for (p, q) in [(a, uc - w), (uc + w, c)] { if q - p > 0.15 { self.bx(pl, "Glow", p, q, z0, zt, e + 0.02, e + 0.12, "bd") } }
            self.bx(pl, "Trim", a, c, 0.05, 0.11, -deep, 1.2, "bd");
        } else {
            self.q(pl, "Trim", a - side, c + side, 0.0, z1 + 0.34, 0.05);
            self.m.quad("Trim", p(a, 0.12, 1.2), p(c, 0.12, 1.2), p(c, 0.12, 0.0), p(a, 0.12, 0.0));
            self.q(pl, "Room", a + 0.4, c - 0.4, 0.06, z1 - 0.2, 0.10); self.q(pl, "Door", (a + c) / 2.0 - 0.7, (a + c) / 2.0 + 0.7, 0.06, z1 - 0.3, 0.14);
        }
        if self.m.near() {
            self.leaves(pl, uc, z0, zt, e + 0.02, w);
            self.bx(pl, "Door", a, c, zt, zt + 0.14, e + 0.02, e + 0.2, "blr");
            let f = Pl::new(pl.p(0.0, 0.0, 0.28), pl.x, pl.y);
            for u in [a - side / 2.0, c + side / 2.0] { self.lamp(&f, u, (z1 - 0.45).min(2.15)) }
        } else if self.m.mid() { self.q(pl, "Door", uc - w * 0.45, uc + w * 0.45, z0, zt, e + 0.10) }
        self.bx(pl, "Trim", a - side, a, 0.0, z1 + 0.02, 0.0, 0.30, "bdt");
        self.bx(pl, "Trim", c, c + side, 0.0, z1 + 0.02, 0.0, 0.30, "bdt");
        self.bx(pl, "Trim", a - side, c + side, z1, z1 + 0.34, 0.0, 0.30, "b");
        self.bx(pl, "Canopy", a - side - 0.1, c + side + 0.1, z1 + 0.10, z1 + 0.36, 0.02, out, "");
        let (z, bw) = (z1 + 0.36, (c - a + 2.0 * side - 0.3).min(3.6)); // the board stands on the canopy, in a frame of the door's colour
        self.bx(pl, "Door", uc - bw / 2.0 - 0.07, uc + bw / 2.0 + 0.07, z, z + 0.76, out - 0.26, out - 0.13, "d");
        self.board(pl, uc, z + 0.38, bw, 0.60, out - 0.10);
    }
    // ------------------------------------------------------------ plants and street things
    #[allow(clippy::too_many_arguments)]
    fn stack(&mut self, m: &str, l: &[V2], n: usize, cap: bool, x: f64, y: f64, t: f64) {
        let rg: Vec<Vec<V3>> = l.iter().map(|q| ring(x, y, q[1], q[0], n, t)).collect();
        for w in rg.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(m, w[0][i], w[0][j], w[1][j], w[1][i]) } }
        if cap { self.m.poly(m, &rg[rg.len() - 1]) }
    }
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64) {
        let t = self.r.random() * 2.0; // (the same chances at every level)
        if self.m.near() { self.stack("Leaf", &[[r * 0.85, z], [r, z + h * 0.45], [r * 0.5, z + h]], 5, true, x, y, t) }
    }
    fn tree(&mut self, x: f64, y: f64, z: f64) {
        let (h, r) = (4.2, 1.25);
        if self.m.mid() { self.stack("Wood", &[[0.12, z], [0.09, z + h * 0.5]], self.m.pick(5, 3, 3), false, x, y, 0.0) }
        if self.m.mid() { self.stack("Leaf", &[[0.2, z + h * 0.36], [r * 0.85, z + h * 0.5], [r, z + h * 0.68], [r * 0.62, z + h * 0.9], [0.12, z + h]], self.m.pick(8, 6, 5), true, x, y, 0.3) }
        else { self.stack("Leaf", &[[r * 0.8, z + h * 0.42], [r * 0.95, z + h * 0.7], [0.02, z + h]], 5, false, x, y, 0.3) }
    }
    /// `tr` puts a tree in it, at bush number `ti` (else the middle one)
    #[allow(clippy::too_many_arguments)]
    fn planter(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, h: f64, gap: f64, tr: bool, m: &str, ti: Option<i64>) {
        let (a, b) = (x1 - x0, y1 - y0);
        let n = ((a.max(b) / gap) as i64).max(1);
        let r = (a.min(b) * 0.52).min(0.5);
        if self.m.mid() { self.bo(m, x0, y0, z, x1, y1, z + h, "b") }
        if self.m.l == 1 && !(tr && n == 1) { let e = (a.min(b) / 2.0 - r * 0.72).max(0.0); self.bo("Leaf", x0 + e, y0 + e, z + h - 0.04, x1 - e, y1 - e, z + h + 0.38, "b") }
        if self.m.l == 2 && a.max(b) > if tr { 3.2 } else { 2.4 } { self.bo(m, x0, y0, z, x1, y1, z + h + 0.1, "btk"); let q = rect(x0 + 0.05, y0 + 0.1, x1 - 0.05, y1 - 0.05); self.m.prism("Leaf", &q, z + h, z + h + 0.34, None, None); self.flat(q[0][0], q[0][1], q[2][0], q[2][1], z + h + 0.34, "Leaf") }
        for i in 0..n {
            let f = (i as f64 + 0.5) / n as f64;
            let (x, y) = if a >= b { (x0 + a * f, (y0 + y1) / 2.0) } else { ((x0 + x1) / 2.0, y0 + b * f) };
            if tr && i == ti.map_or(n / 2, |t| t.rem_euclid(n)) { self.tree(x, y, z + h - 0.05); continue }
            let (p, q) = (r * (0.85 + 0.25 * self.r.random()), 0.42 + 0.3 * self.r.random());
            self.bush(x, y, z + h - 0.04, p, q);
        }
    }
    fn table(&mut self, x: f64, y: f64, z: f64, col: &str, par: bool) {
        if !self.m.near() { // the parasol, or the bare table
            if par { let k = self.m.pick(8, 6, 4); let r = self.m.pick(1.25, 1.33, 1.48); self.stack(col, &[[r, z + 2.2], [r, z + 2.36], [0.08, z + 2.85]][self.m.l as usize - 1..], k, true, x, y, 0.39) }
            else if self.m.mid() { self.m.poly("Trim", &ring(x, y, z + 0.76, 0.45, 4, 0.0)) }
            if self.m.mid() { for t in [0.4f64, 2.4, 4.4] { let (q, w) = (x + t.cos() * 0.82, y + t.sin() * 0.82); self.flat(q - 0.22, w - 0.22, q + 0.22, w + 0.22, z + 0.40, "Wood") } }
            else { self.flat(x - 0.9, y - 1.0, x + 0.8, y + 0.7, z + 0.40, "Bower") } // the stools and their shade, in one tone
            return;
        }
        self.stack("Trim", &[[0.10, z], [0.10, z + 0.7]], 4, false, x, y, 0.0);
        self.stack("Trim", &[[0.45, z + 0.7], [0.45, z + 0.76]], 8, true, x, y, 0.0);
        for t in [0.4f64, 2.4, 4.4] { let (q, w) = (x + t.cos() * 0.82, y + t.sin() * 0.82); self.bo("Wood", q - 0.19, w - 0.19, z, q + 0.19, w + 0.19, z + 0.46, "b") }
        if par {
            self.stack(col, &[[1.25, z + 2.2], [1.25, z + 2.36], [0.08, z + 2.85]], 8, true, x, y, 0.39);
            let mut r = ring(x, y, z + 2.2, 1.25, 8, 0.39);
            r.reverse();
            self.m.poly(col, &r);
            self.stack("Frame", &[[0.05, z + 0.76], [0.05, z + 2.25]], 4, false, x, y, 0.0);
        }
    }
    fn lamp(&mut self, pl: &Pl, u: f64, v: f64) {
        if !self.m.near() { return }
        self.bx(pl, "Frame", u - 0.05, u + 0.05, v + 0.12, v + 0.2, 0.0, 0.42, "b");
        self.bx(pl, "Cloth", u - 0.13, u + 0.13, v - 0.2, v + 0.12, 0.28, 0.54, "");
    }
    /// an awning whose front edge carries a blank board for the shop's name
    #[allow(clippy::too_many_arguments)]
    fn awning(&mut self, pl: &Pl, a: f64, c: f64, z: f64, d: f64, m: &str) {
        let (drop, t) = (0.36, 0.42);
        let p = [pl.p(a, z, 0.02), pl.p(c, z, 0.02), pl.p(c, z - drop, d), pl.p(a, z - drop, d)];
        self.m.quad(m, p[3], p[2], p[1], p[0]);
        let q = [pl.p(a, z - drop - t, d), pl.p(c, z - drop - t, d)];
        self.m.quad("Canopy", q[0], q[1], p[2], p[3]);
        self.board(pl, (a + c) / 2.0, z - drop - t / 2.0, (c - a - 0.24).min(4.6), 0.36, d + 0.03);
        if !self.m.mid() { return self.m.quad("Canopy", q[1], q[0], p[3], p[2]) }
        self.m.poly(m, &[p[0], q[0], p[3]]);
        self.m.poly(m, &[p[1], p[2], q[1]]);
        if !self.m.near() { return }
        let k = p.map(|q| sub(q, [0.0, 0.0, 0.03]));
        let e = mul(pl.z, 0.03);
        self.m.quad(m, k[0], k[1], k[2], k[3]);
        self.m.quad("Canopy", sub(q[1], e), sub(q[0], e), sub(p[3], e), sub(p[2], e));
        self.m.quad("Canopy", sub(q[0], e), sub(q[1], e), q[1], q[0]);
        self.m.poly(m, &[p[0], p[3], q[0]]);
        self.m.poly(m, &[p[1], q[1], p[2]]);
    }
    fn bench(&mut self, x0: f64, x1: f64, y: f64, z: f64) {
        if !self.m.mid() { return self.flat(x0, y - 0.28, x1, y + 0.28, z + 0.50, "Wood") }
        for x in [x0 + 0.25, x1 - 0.25] { self.bo("Trim", x - 0.12, y - 0.24, z, x + 0.12, y + 0.24, z + 0.40, "b") }
        self.bo("Wood", x0, y - 0.28, z + 0.40, x1, y + 0.28, z + 0.50, "");
    }
    /// a sign that stands out from a pier: the works wear a gear, small shop signs a plain disc
    #[allow(clippy::too_many_arguments)]
    fn blade(&mut self, pl: &Pl, u: f64, z0: f64, z1: f64, h0: f64, h1: f64, gear: bool) {
        self.bx(pl, "Canopy", u - 0.07, u + 0.07, z0, z1, h0, h1, "");
        for z in [z0 + 0.12, z1 - 0.18] { self.bx(pl, "Frame", u - 0.03, u + 0.03, z, z + 0.06, 0.0, h0, "b") }
        if !self.m.near() && !(gear && self.m.mid()) { return }
        let (hc, zc) = ((h0 + h1) / 2.0, if gear { z1 - (h1 - h0) / 2.0 } else { (z0 + z1) / 2.0 });
        let r = (h1 - h0) * if gear { 0.40 } else { 0.30 };
        let near = self.m.near();
        let n = if gear && near { 32 } else { 10 };
        for s in [-1.0, 1.0] {
            let face = |n: usize, h: f64, r: &dyn Fn(usize) -> f64| -> Vec<V3> {
                let mut p: Vec<V3> = (0..n).map(|i| { let t = 2.0 * PI * i as f64 / n as f64; pl.p(u + s * h, zc + r(i) * t.sin(), hc + r(i) * t.cos()) }).collect();
                if s > 0.0 { p.reverse() }
                p
            };
            let p = face(n, 0.085, &|i| r * if gear && near && i % 4 >= 2 { 0.74 } else if gear && !near { 0.8 } else { 1.0 });
            self.m.poly("Cloth", &p);
            if gear && near {
                let p = face(10, 0.10, &|_| r * 0.34);
                self.m.poly("Canopy", &p);
                self.bx(pl, "Cloth", u + if s > 0.0 { 0.07 } else { -0.085 }, u + if s > 0.0 { 0.085 } else { -0.07 }, z0 + 0.18, z0 + 0.30, h0 + 0.1, h1 - 0.1, "b");
            }
        }
    }
    fn vent(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64) {
        match self.m.l {
            0 => {
                self.stack("Roof2", &[[r * 0.7, z], [r * 0.7, z + h * 0.55]], 8, false, x, y, 0.0);
                self.stack("Roof2", &[[r * 1.25, z + h * 0.5], [r * 1.25, z + h * 0.72], [r * 0.25, z + h]], 8, true, x, y, 0.0);
            }
            1 => { self.stack("Roof2", &[[r * 0.8, z], [r * 1.25, z + h * 0.5], [r * 1.25, z + h * 0.72], [r * 0.25, z + h]], 5, true, x, y, 0.0) }
            _ => { let q = ring(x, y, z, r * 1.45, 4, 0.4); for i in 0..4 { self.m.poly("Roof2", &[q[i], q[(i + 1) % 4], [x, y, z + h * 1.1]]) } }
        }
    }
    // ------------------------------------------------------------ piers, ribs, the foot of the wall
    /// `back`: how far it reaches back over the roof (the lantern's piers), else just through the coping
    #[allow(clippy::too_many_arguments)]
    fn pier(&mut self, pl: &Pl, u: f64, zt: f64, w: f64, out: f64, cap: bool, back: f64) {
        let (a, b) = (u - w / 2.0, u + w / 2.0);
        if !self.m.mid() { // one shaft and its cap
            self.bx(pl, "Pier", a, b, 0.0, zt, 0.0, out, "btd");
            self.q(pl, "Trim", a - 0.07, b + 0.07, 0.0, 0.62, out + 0.07);
            if cap { self.cap(pl, a - 0.06, b + 0.06, zt - 0.02, zt + 0.26, -0.46, out + 0.08) }
            if back < 0.0 { let h = self.h; self.bx(pl, "Pier", a, b, h, zt, back, 0.01, "tdf") }
            return;
        }
        self.bx(pl, "Pier", a, b, 0.0, zt, 0.0, out, "btd");
        if back < 0.0 { let h = self.h; self.bx(pl, "Pier", a, b, h, zt, back, 0.01, "tdf") }
        else if cap && zt > self.low { let z = self.low - 0.3; self.bx(pl, "Pier", a, b, z, zt, -0.40, 0.01, "tdf") }
        self.bx(pl, "Trim", a - 0.07, b + 0.07, 0.0, 0.62, 0.0, out + 0.07, "bd");
        if cap { self.bx(pl, "Trim", a - 0.06, b + 0.06, zt - 0.02, zt + 0.26, -0.46, out + 0.08, if self.m.near() { "" } else { "d" }) }
    }
    /// a cap whatever its size, without its underside
    #[allow(clippy::too_many_arguments)]
    fn cap(&mut self, pl: &Pl, a: f64, b: f64, z0: f64, z1: f64, h0: f64, h1: f64) {
        let c = |u, v, h| pl.p(u, v, h);
        let z0 = z0 - 0.45; // (down to the coping, where near by there is a neck of brick)
        self.m.quad("Trim", c(a, z0, h1), c(b, z0, h1), c(b, z1, h1), c(a, z1, h1));
        self.m.quad("Trim", c(b, z0, h0), c(a, z0, h0), c(a, z1, h0), c(b, z1, h0));
        self.m.quad("Trim", c(a, z0, h0), c(a, z0, h1), c(a, z1, h1), c(a, z1, h0));
        self.m.quad("Trim", c(b, z0, h1), c(b, z0, h0), c(b, z1, h0), c(b, z1, h1));
        self.m.quad("Trim", c(a, z1, h1), c(b, z1, h1), c(b, z1, h0), c(a, z1, h0));
    }
    /// `level`: one square block that both copings run into
    fn corner(&mut self, x: f64, y: f64, sx: f64, sy: f64, zt: f64, level: bool) {
        let (w, out, e) = (1.12, 0.40, 0.07);
        let two = |p: f64, q: f64| (p.min(q), p.max(q));
        let ((a, b), (c, d)) = (two(x + sx * out, x - sx * (w - out)), two(y + sy * out, y - sy * (w - out)));
        self.bo("Pier", a, c, 0.0, b, d, zt, "b");
        self.bo("Trim", a - e, c - e, 0.0, b + e, d + e, 0.62, self.m.pick("b", "b", "bt"));
        let (z0, z1) = if level { (zt - 0.50, zt + 0.07) } else { (zt - 0.02, zt + 0.26) };
        self.bo("Trim", a - e, c - e, z0, b + e, d + e, z1, "");
    }
    /// shallow upright ribs that carry the wall's lines into the gable
    fn ribs(&mut self, pl: &Pl, prof: &[V2], ua: f64, ub: f64, z: &dyn Fn(f64) -> f64) {
        let (out, top) = (0.10, 0.40);
        let k0 = round((ub - ua) / 0.78).max(1);
        let k = self.m.pick(k0, k0.div_ceil(2), 2); // from afar fewer, broader and flat
        let w = 0.20 * k0 as f64 / k as f64 * self.m.pick(1.0, 1.1, 1.0);
        for i in 0..k {
            let u = ua + (ub - ua) * (i as f64 + 0.5) / k as f64;
            let (t, b) = (on(prof, u - w / 2.0).min(on(prof, u + w / 2.0)) - top, z(u));
            if t - b > 0.35 { if self.m.near() { self.bx(pl, "Rib", u - w / 2.0, u + w / 2.0, b, t, 0.0, out, "bt") } else { self.q(pl, "Rib", u - w / 2.0, u + w / 2.0, b, t, 0.05) } }
        }
    }
    fn plinth(&mut self, pl: &Pl, u0: f64, u1: f64, ops: &[Op]) {
        if !self.m.mid() { self.q(pl, "Trim", u0, u1, 0.0, 0.62, 0.04); return }
        let mut low: Vec<&Op> = ops.iter().filter(|o| o.z < 0.5).collect();
        low.sort_by(|a, b| a.a.partial_cmp(&b.a).unwrap());
        let mut c = u0;
        for o in low { if o.a - c > 0.1 { self.bx(pl, "Trim", c, o.a, 0.0, 0.5, 0.0, 0.07, "bdlr") } c = o.b }
        if u1 - c > 0.1 { self.bx(pl, "Trim", c, u1, 0.0, 0.5, 0.0, 0.07, "bdlr") }
    }
}

/// Where everything stands: the pier lines, the roof's sections, which bays are offices.
struct Plan {
    w: f64, d: f64, floors: usize, h: f64, low: f64, sh: u8, gr: u8,
    x0: f64, x1: f64, y0: f64, y1: f64, wb: f64, db: f64,
    /// module lines across the front, pier lines back, and the roof's section over each module
    xs: Vec<f64>, yb: Vec<f64>, profs: Vec<Vec<V2>>, n: usize, ny: usize,
    /// the lantern hall's module, and how many modules each wing has
    nave: Option<usize>, na: usize, wn: f64,
    /// ridge of the teeth, of the wings' teeth; eave and gable of the lantern hall
    pk: f64, wt: f64, ze: f64, ne: f64,
    off: Vec<bool>, od: usize, ofl: usize, oz: f64, oh: f64, yf: f64, yo: f64, kb: usize,
    ent: usize, ck: usize, yc: f64, s: f64,
}
const TP: f64 = 0.95;
impl Plan {
    fn new(lot: Lot, level: u8) -> Plan {
        let (w, d, sh, gr) = (lot.w, lot.d, lot.shape.clamp(1, 3), lot.ground.clamp(1, 3));
        let floors = lot.floors.max(1) as usize;
        let h = floors as f64 * FL;
        let s = if lot.raised { 0.36 } else { [3.5, 3.9, 2.2][gr as usize - 1] };
        let (x0, x1, y0, y1) = (-w / 2.0 + 0.36, w / 2.0 - 0.36, -d / 2.0 + s, d / 2.0 - 0.36);
        let (wb, db) = (x1 - x0, y1 - y0);
        let ny = round(db / if sh == 3 { 7.6 } else { 5.3 }).max(if gr == 3 { 3 } else { 2 });
        let bp = db / ny as f64;
        let yb: Vec<f64> = (0..=ny).map(|j| y0 + j as f64 * bp).collect();
        let (low, pk) = (h + 0.45, h + 3.5);
        let wn = (wb * 0.30).max(8.6).min(15.5).min(wb * 0.48);
        let (ze, ne) = (h + 4.2, h + 4.42);
        let np = ne + wn / 2.0 * 0.17;
        let even = |n: usize| -> Vec<f64> { (0..=n).map(|i| x0 + wb * i as f64 / n as f64).collect() };
        let (mut nave, mut na) = (None, 0);
        let xs = match sh {
            1 => even(round(wb / 8.5).max(2)),
            2 => even(round(wb / 10.7).max(2)),
            _ => {
                na = round((wb - wn) / 2.0 / 5.6).max(1);
                nave = Some(na);
                let aw = (wb - wn) / 2.0 / na as f64;
                (0..=na).map(|i| x0 + i as f64 * aw).chain((0..=na).map(|i| x0 + na as f64 * aw + wn + i as f64 * aw)).collect()
            }
        };
        let n = xs.len() - 1;
        let profs = (0..n).map(|i| {
            let (a, b) = (xs[i], xs[i + 1]);
            match sh {
                1 if level == 2 => vec![[a, low], [b - 1.2, pk], [b - 0.38, low], [b, low]],
                1 => vec![[a, low], [a + 0.35, low], [b - 1.2, pk], [b - 0.38, low + 0.25], [b - 0.36, low], [b, low]],
                2 => { let mut p = vec![[a, low]]; p.extend(arc(a + 0.42, b - 0.42, low, 2.72, [12, 8, 6][level.min(2) as usize])); p.push([b, low]); p }
                _ if i != na => vec![[a, low], [b, low]],
                _ => vec![[a, ne], [(a + b) / 2.0, np], [b, ne]],
            }
        }).collect();
        // which modules the offices take at the front, and how deep
        let mut off = vec![false; n];
        let mut od = 0;
        let narrow = xs.windows(2).map(|q| q[1] - q[0]).fold(f64::MAX, f64::min) < 3.6;
        if gr == 1 {
            if sh != 3 || na < 3 { off[n - 1] = !narrow } else { off[n - 2] = true; off[n - 1] = true }
            od = if bp < 6.0 { 2 } else { 1 };
        }
        if gr == 3 {
            for (i, o) in off.iter_mut().enumerate() { *o = Some(i) != nave }
            od = if db < 45.0 || sh == 3 { 1 } else { 2 };
            if sh == 3 && (wb - wn) / 2.0 / (na as f64) < 4.0 { off.fill(false) }
        }
        if !off.contains(&true) { od = 0 }
        if off.contains(&true) { od = od.min(if gr == 3 { ny - 2 } else { ny - 1 }).max(1) }
        let ofl = if gr == 1 { floors + 1 } else { floors.max(2) };
        let oz = if gr == 1 || floors == 1 { pk - 0.95 } else { h };
        let ck = if sh == 3 { if na < 3 { na } else { 2 } } else { 1 };
        Plan {
            w, d, floors, h, low, sh, gr, x0, x1, y0, y1, wb, db, n, ny, nave, na, wn, pk, wt: h + 2.95, ze, ne, off, od, ofl, oz, oh: oz / ofl as f64,
            yf: y0 + if sh == 3 && gr == 3 && od > 0 { 1.3 } else { 0.0 }, yo: yb[od], yc: yb[ny - 1], kb: if wb / n as f64 >= 7.0 { 2 * n } else { n },
            ent: nave.unwrap_or(n / 2), ck, s, xs, yb, profs,
        }
    }
    fn wingprof(&self, a: f64, b: f64, off: f64) -> Vec<V2> { let l = self.low; vec![[a, l], [a + 0.36 + off, l], [a + 0.38 + off, l + 0.25], [a + 1.2 + off, self.wt], [b - 0.35, l], [b, l]] }
    fn offices(&self) -> bool { self.off.contains(&true) }
    /// the first office module
    fn first(&self) -> usize { self.off.iter().position(|o| *o).unwrap_or(0) }
    fn kind(&self, i: usize) -> Kind {
        let nave = Some(i) == self.nave;
        let free = self.off.iter().filter(|o| !**o).count() as f64;
        match self.gr {
            2 => if i == self.ent { Kind::Gate } else { Kind::Shop },
            3 if nave => Kind::Gate,
            _ if nave => Kind::Door,
            1 => if self.xs[i + 1] - self.xs[i] > 4.4 && i < round(free * 0.42).max(1) && self.nave.map_or(true, |v| i < v) { Kind::Dock } else { Kind::Door },
            _ => Kind::Sash,
        }
    }
}
/// The openings of one bay, collected before its wall is drawn round them.
#[derive(Default)]
struct Holes { ops: Vec<Op>, fill: Vec<Fill> }
impl Holes { fn add(&mut self, f: Fill, o: Op) { self.ops.push(o); self.fill.push(f) } }

impl B<'_> {
    /// One bay of a front, pier line to pier line, under its own piece of the roof.
    #[allow(clippy::too_many_arguments)]
    fn module(&mut self, p: &Plan, pl: &Pl, prof: &[V2], kind: Kind, i: usize, nave: bool, side: bool) -> Holes {
        let (h, one, low) = (p.h, self.one, p.low);
        let (u0, u1) = (prof[0][0], prof[prof.len() - 1][0]);
        let (a, b) = (u0 + PW / 2.0 + 0.12, u1 - PW / 2.0 - 0.12);
        let w = b - a;
        let peak = prof.iter().fold(prof[0], |m, q| if q[1] > m[1] { *q } else { m });
        let top = peak[1];
        let mid = (u0 + u1) / 2.0;
        let mut o = Holes::default();
        let (hd, hs) = (3.12, if one { 3.38 } else { 3.15 });
        let (a0, b0) = (u0 + PW / 2.0 + 0.06, u1 - PW / 2.0 - 0.06);
        let mut rb: Option<(f64, f64)> = None;
        let mut subs: Vec<V2> = vec![];
        let street = pl.z[1] < -0.5;
        let mut sign = false;
        let gable = |x0: f64, x1: f64| Op { a: x0, b: x1, z: h + 0.32, top: Top::L([x0, peak[0], x1].iter().map(|s| [*s, on(prof, *s) - 0.82]).collect()) };
        let lunette = || { let c = (u1 - u0) / 2.0 - 1.55; Op { a: mid - c, b: mid + c, z: h + 0.12, top: Top::L(arc(mid - c, mid + c, h + 0.62, 1.62, 8)) } };
        let nine = Fill::Top { n: 9, bar: Some(h + 2.1) };
        let six = Fill::Top { n: 6, bar: None };
        if kind == Kind::Gate && (nave || p.sh == 2) { // the way in: a portal in the middle, windows left and right
            let ps = (w * 0.36).min(3.5).max(2.2);
            let fl = (w - ps - 0.9 - 1.0) / 2.0;
            let m0 = (a + b) / 2.0;
            o.add(Fill::Portal { side: 0.45 }, Op::new(m0 - ps / 2.0, m0 + ps / 2.0, 0.08, 2.78));
            if fl > 1.1 {
                for (s0, s1) in [(a + 0.1, a + 0.1 + fl), (b - 0.1 - fl, b - 0.1)] {
                    o.add(if p.gr == 3 || fl < 2.6 { Fill::Shop { doors: false } } else { Fill::Stall }, Op::new(s0, s1, 0.08, 2.98));
                    subs.push([s0, s1]);
                }
            }
            subs.push([m0 - ps / 2.0, m0 + ps / 2.0]);
            if nave { o.add(nine, gable(a + 0.1, b - 0.1)); self.bx(pl, "Canopy", a + 0.1, b - 0.1, h - 0.30, h + 0.06, 0.0, 0.12, "b") }
            else { o.add(six, lunette()) }
        } else if side || (kind == Kind::Sash && !nave) { // daylight factory: steel sash from pier to pier
            if side && kind == Kind::Door {
                o.add(Fill::Door, Op::new(a0, b0, 0.08, 3.0));
                subs = vec![[a0, b0]];
                self.bx(pl, "Canopy", a0 - 0.1, b0 + 0.1, 3.34, 3.52, 0.0, 0.92, "");
                self.door_at(pl, (a0 + b0) / 2.0);
                if self.m.near() { for u in [(a0 * 3.0 + b0) / 4.0, (a0 + b0 * 3.0) / 4.0] { self.bx(pl, "Cloth", u - 0.16, u + 0.16, 3.20, 3.34, 0.35, 0.67, "t") } }
            } else {
                subs = if b0 - a0 < 7.4 { vec![[a0, b0]] } else { vec![[a0, (a0 + b0) / 2.0 - 0.28], [(a0 + b0) / 2.0 + 0.28, b0]] };
                for s in &subs { o.add(Fill::Sash { rows: 3, vent: true }, Op::new(s[0], s[1], 1.0, hs)) }
            }
            if top > h + 1.0 && (side || p.sh != 2) { rb = Some((a + 0.1, b - 0.1)) }
            if !side && p.sh == 2 && top > h + 2.0 { o.add(six, lunette()) }
        } else if kind == Kind::Gate { // sawtooth gable: the portal stands under the tooth
            let right = peak[0] > mid;
            let dw = (w * 0.56).max(3.0).min(4.4);
            let (d0, d1) = if right { (b - 0.1 - dw, b - 0.1) } else { (a + 0.1, a + 0.1 + dw) };
            let (s0, s1) = if right { (a + 0.1, d0 - 0.35) } else { (d1 + 0.35, b - 0.1) };
            let e = 0.42;
            o.add(Fill::Portal { side: e }, Op::new(d0 + e, d1 - e, 0.08, 2.78));
            subs.push([d0 + e, d1 - e]);
            if s1 - s0 > 1.0 { o.add(Fill::Shop { doors: false }, Op::new(s0, s1, 0.08, 2.98)); subs.push([s0, s1]) }
            let zz = h + 0.12;
            let e0 = if right { peak[0] - (top - 1.0 - zz - 0.35) / ((top - low) / (peak[0] - u0 - 0.35)) } else { 0.0 };
            let (q0, q2) = ((a + 0.3).max(e0), d1.min(b - 0.1));
            let q: Vec<V2> = [[q0, on(prof, q0) - 0.85], [peak[0], top - 0.85], [q2, on(prof, q2) - 0.85]].into_iter().filter(|q| q[1] > zz + 0.1).collect();
            if q.len() > 1 { o.add(six, Op { a: q[0][0], b: q[q.len() - 1][0], z: zz, top: Top::L(q) }) }
        } else if kind == Kind::Sash {
            let k = if w > 6.4 { 3 } else { 1 };
            let g = (w - 0.6 * (k - 1) as f64) / k as f64;
            for q in 0..k { let s0 = a + q as f64 * (g + 0.6); o.add(Fill::Sash { rows: 3, vent: q == k / 2 }, Op::new(s0, s0 + g, 1.0, hs)); subs.push([s0, s0 + g]) }
            o.add(nine, gable(a, b));
        } else if p.sh == 1 && top > h + 2.0 { // sawtooth gable: a tall door under the tooth, a window under the slope
            let right = peak[0] > mid;
            let tall = if one { 4.35 } else { hd };
            let dw = if w > 5.0 { (w * 0.56).min(4.3) } else { w - 0.6 };
            let (d0, d1) = if right { (b - 0.25 - dw, b - 0.25) } else { (a + 0.25, a + 0.25 + dw) };
            let (s0, s1) = if right { (a + 0.1, d0 - 0.55) } else { (d1 + 0.55, b - 0.1) };
            let two = s1 - s0 > 1.0;
            if kind == Kind::Door && one && right && street { // a board over the door, where the gable is tall enough
                let (uc, ul) = ((d0 + d1) / 2.0, u0 + 0.35 + (h + 2.15 - low) / (top - low) * (peak[0] - u0 - 0.35));
                let bw = (2.0 * (uc - ul)).min(3.0);
                if bw >= 1.6 { sign = true; self.bx(pl, "Canopy", uc - bw / 2.0 - 0.07, uc + bw / 2.0 + 0.07, h + 1.10, h + 1.70, 0.0, 0.07, "b"); self.board(pl, uc, h + 1.40, bw, 0.46, 0.10) }
            }
            if kind == Kind::Shop {
                o.add(Fill::Stall, Op::new(d0, d1, 0.08, 2.98));
                if two { o.add(Fill::Shop { doors: i % 2 == 0 }, Op::new(s0, s1, 0.08, 2.98)) }
                let (f0, f1, zz) = (s0.min(d0), s1.max(d1), h + 0.12);
                let mut us = vec![f0, f1, if f0 < peak[0] && peak[0] < f1 { peak[0] } else { f0 }];
                us.sort_by(|a, b| a.partial_cmp(b).unwrap());
                us.dedup();
                let mut q: Vec<V2> = us.iter().map(|u| [*u, on(prof, *u) - 0.85]).collect();
                if q.iter().any(|p| p[1] <= zz + 0.35) { // start the raked window where it is tall enough
                    let k = q.len();
                    let (e, f) = if right { (q[0], q[1]) } else { (q[k - 1], q[k - 2]) };
                    let st = [e[0] + (f[0] - e[0]) * (zz + 0.35 - e[1]) / (f[1] - e[1]), zz + 0.35];
                    if right { q[0] = st } else { q[k - 1] = st }
                }
                o.add(six, Op { a: q[0][0], b: q[q.len() - 1][0], z: zz, top: Top::L(q) });
            } else {
                o.add(Fill::Door, if kind == Kind::Dock { Op::new(d0, d1, 1.05, if one { 3.42 } else { hd + 0.1 }) } else { Op::new(d0, d1, 0.08, tall) });
                if two { o.add(Fill::Sash { rows: 3, vent: false }, Op::new(s0, s1, 1.0, hs)) }
                if !sign { rb = Some((a + 0.05, b - 0.05)) } // (a gable with a board stays plain)
            }
            if two { subs.push([s0, s1]) }
            subs.push([d0, d1]);
        } else if p.sh == 2 && top > h + 2.0 {
            let g = (w - 0.75) / 2.0;
            subs = if w > 5.5 { vec![[a + 0.1, a + g], [b - g, b - 0.1]] } else { vec![[a + 0.1, b - 0.1]] };
            for (q, s) in subs.iter().enumerate() {
                match kind {
                    Kind::Shop => o.add(if q == i % 2 { Fill::Stall } else { Fill::Shop { doors: i % 2 == 0 } }, Op::new(s[0], s[1], 0.08, 2.98)),
                    Kind::Dock => o.add(Fill::Door, Op::new(s[0], s[1], 1.05, 3.2)),
                    _ => o.add(Fill::Door, Op::new(s[0], s[1], 0.08, hd)),
                }
            }
            o.add(six, lunette());
        } else if nave {
            let k = if w > 6.4 { 3 } else { 1 };
            let g = (w - 0.7 * (k - 1) as f64 - 0.2) / k as f64;
            for q in 0..k { let s0 = a + 0.1 + q as f64 * (g + 0.7); subs.push([s0, s0 + g]); o.add(Fill::Door, Op::new(s0, s0 + g, 0.08, hd)) }
            o.add(nine, gable(subs[0][0], subs[k - 1][1]));
            self.bx(pl, "Canopy", a + 0.1, b - 0.1, h - 0.36, h + 0.10, 0.0, 0.16, "b");
            if street { self.board(pl, (a + b) / 2.0, h - 0.13, (w * 0.45).min(3.6), 0.36, 0.19) }
        } else {
            let e = ((w - 4.6) / 2.0).max(0.0);
            subs = if w < 7.6 { vec![[a + 0.1 + e, b - 0.1 - e]] } else { vec![[a + 0.1, (a + b) / 2.0 - 0.35], [(a + b) / 2.0 + 0.35, b - 0.1]] };
            for (q, s) in subs.iter().enumerate() {
                match kind {
                    Kind::Shop => o.add(if (i + q) % 2 == 0 { Fill::Stall } else { Fill::Shop { doors: true } }, Op::new(s[0], s[1], 0.08, 2.98)),
                    Kind::Dock => o.add(Fill::Door, Op::new(s[0], s[1], 1.05, 3.2)),
                    _ => o.add(Fill::Door, Op::new(s[0], s[1], 0.08, hd)),
                }
            }
        }
        let steel = side || kind == Kind::Sash;
        for f in 1..p.floors { for s in &subs {
            let z = f as f64 * FL;
            let (z0, z1) = if steel { (0.85, if f == p.floors - 1 { 3.38 } else { 3.12 }) } else { (0.7, 3.0) };
            o.add(Fill::Sash { rows: if steel { 3 } else { 2 }, vent: false }, Op::new(s[0], s[1], z + z0, z + z1));
        } }
        let long = side && p.sh != 3 && !self.m.mid(); // (`walls` draws these in one piece)
        if !long { self.wall(pl, u0, u1, prof, &o.ops, 0.0, Some(h)); self.plinth(pl, u0, u1, &o.ops); self.ribbon(pl, "Trim", prof, 0.42, -0.46, 0.16) }
        for (f, q) in o.fill.iter().zip(&o.ops) {
            match *f {
                Fill::Sash { rows, vent } => self.sash(pl, q, None, rows, vent),
                Fill::Door => { self.rollup(pl, q); if q.z < 0.5 { let z = q.t(q.a); self.bx(pl, "Trim", q.a - 0.2, q.b + 0.2, z, z + 0.26, 0.0, 0.14, "b") } }
                Fill::Shop { doors } => self.shop(pl, q, doors),
                Fill::Stall => self.stall(pl, q),
                Fill::Portal { side } => self.portal(pl, q, 1.7, side),
                Fill::Top { n, bar } => self.topsash(pl, q, n, bar),
            }
        }
        if let Some((ra, rz)) = rb {
            let base = if one { 3.2 } else { h - 0.15 };
            let zb = |u: f64| o.ops.iter().filter(|q| q.a - 0.25 < u && u < q.b + 0.25).map(|q| q.t(u) + 0.36).fold(base, f64::max);
            self.ribs(pl, prof, ra, rz, &zb);
        }
        o
    }
    // ------------------------------------------------------------ roofs
    /// A pitched metal roof with standing seams: a to b along the eave, d above a; its frame, length and slope. A darker
    /// course lies along the gutter and another under the ridge; `bays` are the lines, along the eave, where the frame
    /// inside shows as a broad pale batten.
    fn slope(&mut self, a: V3, b: V3, d: V3, seams: usize, bays: &[f64]) -> (Pl, f64, f64) {
        let pl = Pl::new(a, sub(b, a), sub(d, a));
        let (l, v) = (dot(sub(b, a), sub(b, a)).sqrt(), dot(sub(d, a), sub(d, a)).sqrt());
        let e = if v > 3.0 { 1.02 } else { 0.0 };
        if e > 0.0 { self.q(&pl, "Roof2", 0.0, l, 0.0, e, 0.0); self.q(&pl, "Roof2", 0.0, l, v - 0.62, v, 0.0) }
        self.q(&pl, "Roof", 0.0, l, e, if e > 0.0 { v - 0.62 } else { v }, 0.0);
        if self.m.near() { for i in 1..seams { let u = l * i as f64 / seams as f64; if bays.iter().all(|b| (b - u).abs() > 0.2) { self.bx(&pl, "Roof", u - 0.035, u + 0.035, 0.0, v, 0.0, 0.06, "btd") } } }
        for u in bays { if self.m.near() { self.bx(&pl, "Frame", u - 0.15, u + 0.15, 0.0, v, 0.0, 0.16, "btd") } else { self.q(&pl, "Frame", u - 0.16, u + 0.16, 0.0, v, 0.08) } }
        (pl, l, v)
    }
    /// steep glass with real mullions, heavier on every bay line
    #[allow(clippy::too_many_arguments)]
    fn glazed(&mut self, pl: &Pl, l: f64, v: f64, bays: usize, lights: usize, b: f64, rail: bool) {
        if l < 0.4 || v < 0.3 { return }
        self.glass(pl, 0.0, l, 0.0, v, 0.0, bays * lights, "RoofGlass");
        if !self.m.near() {
            let n = bays * lights + 1;
            if self.m.mid() {
                for i in 0..n { let k = if i % lights == 0 { 0.30 } else { b * 1.15 }; let u = (l * i as f64 / (n - 1) as f64).max(k / 2.0).min(l - k / 2.0); self.q(pl, "Frame", u - k / 2.0, u + k / 2.0, 0.0, v, 0.10) }
                if rail { self.q(pl, "Frame", 0.0, l, v * 0.5 - 0.06, v * 0.5 + 0.06, 0.06) }
                return;
            }
            let w = ((bays + 1) as f64 * 0.40 + (n - bays - 1) as f64 * b * 3.2) / n as f64;
            self.bars(pl, "Frame", 0.0, l, 0.5, v + 0.2, 0.05, (n, w), (rail as usize, 0.12));
            return;
        }
        for i in 0..=bays * lights {
            let (k, h) = if i % lights == 0 { (0.26, 0.20) } else { (b, 0.11) };
            let u = (l * i as f64 / (bays * lights) as f64).max(k / 2.0).min(l - k / 2.0);
            self.bx(pl, "Frame", u - k / 2.0, u + k / 2.0, 0.0, v, 0.0, h, if h > 0.15 { "bd" } else { "btd" });
        }
        if rail { self.bx(pl, "Frame", 0.0, l, v * 0.5 - 0.05, v * 0.5 + 0.05, 0.0, 0.09, "blr") }
    }
    /// a walkway along the gutter and a ladder up to the ridge
    fn walk(&mut self, pl: &Pl, l: f64, v: f64, u: f64) {
        let s = round(l / 11.0).max(1); // (in lengths, as it is laid)
        let run = |i: usize| 0.5 + (l - 1.0) * i as f64 / s as f64;
        if !self.m.near() { for i in 0..s { self.q(pl, "Pave", run(i), run(i + 1), 0.34, 0.92, 0.12) } if self.m.mid() && u > 0.0 { self.q(pl, "Pave", u + 0.2, u + 0.45, 0.92, v - 0.1, 0.12) } return }
        for i in 0..s { self.bx(pl, "Pave", run(i), run(i + 1), 0.34, 0.92, 0.10, 0.20, match (i, s - 1 - i) { (0, 0) => "b", (0, _) => "br", (_, 0) => "bl", _ => "blr" }) }
        if u < 0.0 { return }
        let n = round((v - 1.2) / 0.75).max(4);
        for s in [0.0, 0.62] { self.bx(pl, "Pave", u + s - 0.05, u + s + 0.05, 0.92, v - 0.1, 0.10, 0.24, "bt") }
        for i in 0..n { let q = 0.92 + (v - 1.2) * (i as f64 + 0.5) / n as f64; self.bx(pl, "Pave", u, u + 0.62, q - 0.05, q + 0.05, 0.12, 0.20, "blr") }
    }
    #[allow(clippy::too_many_arguments)]
    fn flat(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, m: &str) {
        self.m.poly_uv(m, &[[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], &rect(x0, y0, x1, y1), [0.0; 2]);
    }
    /// a walkway along the gutter, and a ladder at u
    fn works(&mut self, pl: &Pl, l: f64, v: f64, u: f64) { if v > 3.5 && l > 4.5 { self.walk(pl, l, v, u) } }
    fn gutter_end(&self, p: &Plan, b: f64) -> f64 { if b < p.x1 - 0.1 { b + 0.52 } else { p.x1 - 0.3 } }
    fn tooth(&mut self, p: &Plan, a: f64, b: f64, j0: usize, j1: usize, cut0: bool) {
        let h = p.h;
        let (y0, y1) = (p.yb[j0] + if cut0 { 0.0 } else { 0.42 }, p.yb[j1] - 0.42);
        let k = j1 - j0;
        let (za, zr, xe, xr) = (h + 0.12, p.pk - 0.42, a + 0.5, b - 1.35);
        // battens on the pier lines, a ventilator in the middle of every second bay (third, on a long roof; none on a small one), the ladder beside a batten
        let bays: Vec<f64> = (1..k).map(|j| y1 - p.yb[j1 - j]).collect();
        let vents: Vec<f64> = (0..k).filter(|j| b - a > 5.6 && ((j0 + j) % if k > 9 { 3 } else { 2 } == 0 || k == 1)).map(|j| (p.yb[j0 + j] + p.yb[j0 + j + 1]) / 2.0).collect();
        let up = bays.get(k / 2).map_or(-1.0, |u| u + 0.3);
        if !self.m.mid() { // slope, glass, gutter
            let (x, z) = (xr + 0.1, zr + 0.1);
            let (pl, l, v) = self.slope([xe, y1, za], [xe, y0, za], [x, y1, z], k * 4, &bays);
            self.works(&pl, l, v, up);
            let g = Pl::new([b - 0.45, y0, h + 0.08], [0.0, 1.0, 0.0], [x - b + 0.45, 0.0, z - h - 0.08]);
            self.glazed(&g, y1 - y0, (x - b + 0.45).hypot(z - h - 0.08), k, 4, 0.10, true);
            for y in vents { let c = lerp2([xe, za], [xr, zr], 0.74); self.vent(c[0], y, c[1] - 0.25, 0.72, 1.45) }
            let e = self.gutter_end(p, b);
            return self.flat(b - 0.5, y0, e, y1, h + 0.08, "Pave");
        }
        let (pl, l, v) = self.slope([xe, y1, za], [xe, y0, za], [xr, y1, zr], k * 4, &bays);
        for y in vents { let c = lerp2([xe, za], [xr, zr], 0.74); self.vent(c[0], y, c[1] - 0.25, 0.72, 1.45) }
        self.works(&pl, l, v, up);
        self.bo("Roof", xr - 0.12, y0, zr - 0.12, xr + 0.26, y1, zr + 0.14, "");
        let g = Pl::new([b - 0.52, y0, h + 0.62], [0.0, 1.0, 0.0], [-(1.35 - 0.52 - 0.18), 0.0, zr - h - 0.72]);
        self.glazed(&g, y1 - y0, 0.65f64.hypot(zr - h - 0.72), k, 4, 0.10, true);
        self.bo("Frame", b - 0.62, y0, h + 0.02, b - 0.42, y1, h + 0.66, "bl");
        let e = self.gutter_end(p, b);
        self.flat(b - 0.5, y0, e, y1, h + 0.08, "Pave");
    }
    #[allow(clippy::too_many_arguments)]
    fn bow(&mut self, p: &Plan, a: f64, b: f64, j0: usize, j1: usize, cut0: bool) {
        let h = p.h;
        let (y0, y1) = (p.yb[j0] + if cut0 { 0.0 } else { 0.42 }, p.yb[j1] - 0.42);
        let k = j1 - j0;
        #[allow(non_snake_case)]
        let K = self.m.pick(10, 8, 6);
        let (near, far) = (self.m.near(), !self.m.mid());
        let ar = arc(a + 0.5, b - 0.5, h + 0.12, 2.62, K);
        let (c, zc) = ((a + b) / 2.0, h + 0.12 + ((b - a) / 2.0 - 0.5).min(2.62));
        let out: Vec<V2> = (0..=K).map(|i| { let (p, q) = (ar[i.saturating_sub(1)], ar[(i + 1).min(K)]); let l = (q[0] - p[0]).hypot(q[1] - p[1]); [-(q[1] - p[1]) / l, (q[0] - p[0]) / l] }).collect();
        let mut strip = |ya: f64, yc: f64, h: f64, m: &str, sides: bool, only: Option<usize>| for i in 0..K {
            if only.map_or(false, |o| o != i) { continue }
            if sides && (i == K / 2 - 1 || i == K / 2) { continue }
            let (p0, p1) = (ar[i], ar[i + 1]);
            let (qa, qb) = ([p0[0] + out[i][0] * h, p0[1] + out[i][1] * h], [p1[0] + out[i + 1][0] * h, p1[1] + out[i + 1][1] * h]);
            self.m.quad(m, [qa[0], ya, qa[1]], [qb[0], ya, qb[1]], [qb[0], yc, qb[1]], [qa[0], yc, qa[1]]);
            if sides && near {
                self.m.quad(m, [p0[0], ya, p0[1]], [p1[0], ya, p1[1]], [qb[0], ya, qb[1]], [qa[0], ya, qa[1]]);
                self.m.quad(m, [p1[0], yc, p1[1]], [p0[0], yc, p0[1]], [qa[0], yc, qa[1]], [qb[0], yc, qb[1]]);
            }
        };
        for i in 0..K { strip(y0, y1, 0.0, if i == 0 || i == K - 1 { "Roof2" } else { "Roof" }, false, Some(i)) }
        for j in 1..k * 4 {
            let y = p.yb[j0] + (p.yb[j1] - p.yb[j0]) * j as f64 / (k * 4) as f64;
            if j % 4 == 0 { strip(y - 0.17, y + 0.17, 0.12, "Frame", true, None) } else if near { strip(y - 0.04, y + 0.04, 0.06, "Roof", true, None) }
        }
        // ridge light
        let (r0, r1, r, zg, zt) = (y0 + if cut0 { 0.4 } else { 0.9 }, y1 - 0.9, if far { 1.35 } else { 1.25 }, zc - if far { 0.35 } else { 0.02 }, zc + if far { 0.70 } else { 0.62 });
        let ri = if far { 0.0 } else { 0.22 };
        if r1 - r0 > 1.6 { // (too short a roof has none)
        for s in [1.0, -1.0] {
            let pl = Pl::new([c + s * r, if s > 0.0 { r0 } else { r1 }, zg], [0.0, s, 0.0], [-s * (r - ri), 0.0, zt - zg]);
            self.glazed(&pl, r1 - r0, (r - ri).hypot(zt - zg), k, 3, 0.09, true);
            let (e, f) = (c + s * (r - 0.02), c + s * (r + 0.14));
            self.bo("Frame", e.min(f), r0 - 0.1, zc - 0.42, e.max(f), r1 + 0.1, zc + 0.06, "");
        }
        self.bo("Frame", c - 0.3, r0 - 0.1, zt - 0.06, c + 0.3, r1 + 0.1, zt + 0.1, "");
        for (y, s) in [(r0, -1.0), (r1, 1.0)] {
            let mut q = vec![[c - r, y, zc - 0.42], [c + r, y, zc - 0.42], [c + r, y, zg], [c + ri.max(0.02), y, zt], [c - ri.max(0.02), y, zt], [c - r, y, zg]];
            if s > 0.0 { q.reverse() }
            self.m.poly("Frame", &q);
        }
        }
        let e = self.gutter_end(p, b);
        self.flat(b - 0.52, y0, e, y1, h + 0.08, "Pave");
    }
    // ------------------------------------------------------------ offices
    /// one front of the offices; `entry` is the bay of the front door
    #[allow(clippy::too_many_arguments)]
    fn office_side(&mut self, p: &Plan, pl: &Pl, us: &[f64], entry: Option<usize>, el: f64, er: f64) {
        let (t, n, oh) = (p.oz + TP, us.len() - 1, p.oh);
        for i in 0..n {
            let (a, b) = (us[i], us[i + 1]);
            let m = (a + b) / 2.0;
            let (c, d) = if Some(i) != entry { let e = if b - a > 3.6 { 0.55 } else { 0.98 }; (a + e, b - e) }
                else if n > 1 { ((a + 0.80).max(m - 1.75), (b - 0.80).min(m + 1.75)) }
                else { let e = ((b - a) / 2.0 - 1.3).min(1.6); (m - e, m + e) };
            let k = round((d - c) / 1.15).max(2);
            let gate = Some(i) == entry;
            let o = Op::new(c, d, if gate { oh + 0.32 } else { 0.62 }, t - 1.35);
            let dr = Op::new(c, d, 0.08, oh - 0.42);
            let ops = if gate { vec![o.clone(), dr.clone()] } else { vec![o.clone()] };
            self.wall(pl, a, b, &[[a, t], [b, t]], &ops, 0.0, None);
            if gate { self.portal(pl, &dr, 1.6, 0.32) }
            self.sash(pl, &o, Some(k), 1, false);
            for f in if gate { 2 } else { 1 }..p.ofl {
                let z = f as f64 * oh;
                if self.m.l == 1 { self.q(pl, "Canopy", c, d, z - 0.38, z + 0.30, -0.10); self.bx(pl, "Frame", c, d, z + 0.30, z + 0.38, -0.28, -0.06, "blrd"); continue }
                if self.m.l == 2 { self.q(pl, "Canopy", c, d, z - 0.38, z + 0.26, 0.14); self.q(pl, "Frame", c, d, z + 0.26, z + 0.80, 0.14); continue }
                self.bx(pl, "Canopy", c, d, z - 0.38, z + 0.30, -0.28, -0.10, "blr");
                self.bx(pl, "Frame", c, d, z + 0.30, z + 0.38, -0.28, -0.06, "blr");
            }
            if self.m.near() { self.bx(pl, "Trim", a, b, t - 1.35, t - 1.13, 0.0, 0.10, "blr") } else { self.q(pl, "Trim", a, b, t - 1.35, t - self.m.pick(0.0, 1.13, 1.03), 0.10) }
            self.plinth(pl, a, b, if gate { std::slice::from_ref(&dr) } else { &[] });
        }
        for u in &us[1..n] { self.pier(pl, *u, t - 0.42, 0.9, 0.40, false, 0.0) }
        self.ribbon(pl, "Trim", &[[us[0] - el, t], [us[n] + er, t]], 0.42, -0.46, 0.34);
    }
    /// brick piers and two floors of glass; ends at a bay line, its roof is a planted terrace
    #[allow(clippy::too_many_arguments)]
    fn office(&mut self, p: &Plan, x0: f64, x1: f64, divs: &[f64], west_: bool, east_: bool) {
        let (yf, y1, z, t) = (p.yf, p.yb[p.od], p.oz, p.oz + TP);
        let ent = if p.sh == 3 && p.gr == 3 { None } else if p.gr == 3 { Some(divs.len() / 2 - 1) } else { Some(0) };
        let (nl, nr) = p.nave.map_or((false, false), |v| ((x0 - p.xs[v + 1]).abs() < 0.01, (x1 - p.xs[v]).abs() < 0.01));
        let (el, er) = (if nl { 0.05 } else { 0.0 }, if nr { 0.05 } else { 0.0 });
        let sf = south(yf);
        self.office_side(p, &sf, divs, ent, el, er);
        if east_ { self.blade(&sf, x1 - 0.36, p.oz - 2.75, p.oz - 0.25, 0.52, 1.50, true) }
        let k = round((y1 - yf) / 4.6).max(if y1 - yf < 6.0 { 1 } else { 2 });
        let ys: Vec<f64> = (0..=k).map(|i| yf + (y1 - yf) * i as f64 / k as f64).collect();
        if east_ { self.office_side(p, &east(p.x1), &ys, None, 0.0, 0.0) }
        else if !nr { let pl = east(x1); let f = [[yf, t], [y1, t]]; self.wall(&pl, yf, y1, &f, &[], p.h.min(t - 0.5) - 0.1, None); self.ribbon(&pl, "Trim", &f, 0.42, -0.46, 0.10) }
        if west_ { let q: Vec<f64> = ys.iter().rev().map(|q| -q).collect(); self.office_side(p, &west(p.x0), &q, None, 0.0, 0.0) }
        else if !nl { let pl = west(x0); let f = [[-y1, t], [-yf, t]]; self.wall(&pl, -y1, -yf, &f, &[], p.h - 0.1, None); self.ribbon(&pl, "Trim", &f, 0.42, -0.46, 0.10) }
        let pl = north(y1);
        self.wall(&pl, -x1, -x0, &[[-x1, t], [-x0, t]], &[], p.h - 0.1, None);
        self.ribbon(&pl, "Trim", &[[-x1 - er, t], [-x0 + el, t]], 0.42, -0.46, 0.20);
        for u in divs { let q = -u.max(x0 + 0.45).min(x1 - 0.45); self.bx(&pl, "Pier", q - 0.42, q + 0.42, p.h, t - 0.42, 0.0, 0.14, "btd") }
        self.bx(&pl, "Trim", -x1, -x0, p.h + 0.10, p.h + 0.42, 0.0, 0.10, "b");
        for (x, sx, f) in [(x0, -1.0, west_), (x1, 1.0, east_)] {
            if f {
                self.corner(x, yf, sx, -1.0, t, true);
                let q = |e: f64, i: f64| { let (a, b) = (x + sx * e, x - sx * i); (a.min(b), a.max(b)) };
                let (a, b) = q(0.40, 0.5);
                self.bo("Pier", a, y1 - 0.6, 0.0, b, y1 + 0.22, t - 0.02, "b");
                let (a, b) = q(0.47, 0.57);
                self.bo("Trim", a, y1 - 0.67, t - 0.50, b, y1 + 0.29, t + 0.07, "");
                let (a, b) = q(0.47, 0.5);
                self.bo("Trim", a, y1 - 0.67, 0.0, b, y1 + 0.29, 0.62, "b");
            } else if !(if sx < 0.0 { nl } else { nr }) {
                self.pier(&sf, x - sx * 0.45, t - 0.02, 0.9, 0.40, false, 0.0);
                self.bo("Trim", x + if sx < 0.0 { -0.07 } else { -0.97 }, yf - 0.47, t - 0.50, x + if sx < 0.0 { 0.97 } else { 0.07 }, yf + 0.46, t + 0.07, "");
            }
        }
        // the parapet's inner faces
        for (pl, a, b, not) in [(sf, x0, x1, false), (north(y1), -x1, -x0, false), (east(x1), yf, y1, nr), (west(x0), -y1, -yf, nl)] {
            if !not { self.m.quad("Wall", pl.p(b, z, -0.42), pl.p(a, z, -0.42), pl.p(a, t - 0.1, -0.42), pl.p(b, t - 0.1, -0.42)) }
        }
        self.flat(x0 + if nl { 0.0 } else { 0.4 }, yf + 0.4, x1 - if nr { 0.0 } else { 0.4 }, y1 - 0.4, z + 0.02, "Pave");
        self.terrace(p, x0, x1, east_);
    }
    /// a raised bed on a terrace: a broad low box of ground cover with a tree and a few bushes
    fn bed(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        self.bo("Wood", x0, y0, z, x1, y1, z + 0.45, "bt");
        self.flat(x0, y0, x1, y1, z + 0.45, "Wood");
        self.flat(x0 + 0.14, y0 + 0.14, x1 - 0.14, y1 - 0.14, z + 0.50, "Leafy");
        let (l, cy) = (x1 - x0, (y0 + y1) / 2.0);
        self.tree(x0 + l * 0.36, cy, z + 0.45);
        for (u, v) in [(0.68, 0.3), (0.80, -0.25), (0.90, 0.2)] { self.bush(x0 + l * u, cy + (y1 - y0) * v, z + 0.48, 0.46, 0.62) }
    }
    /// the offices' roof: planted edges, a pergola, tables
    fn terrace(&mut self, p: &Plan, x0: f64, x1: f64, east_: bool) {
        let (yf, y1, z) = (p.yf, p.yb[p.od], p.oz);
        let e = 0.46;
        self.planter(x0 + e, yf + e, x1 - e, yf + e + 0.75, z + 0.02, 0.5, 0.6, false, "Wood", None);
        if east_ { self.planter(x1 - e - 0.75, yf + e + 0.95, x1 - e, y1 - e, z + 0.02, 0.5, 0.6, false, "Wood", None) }
        let l = x1 - x0;
        let (yy0, yy1) = (yf + 1.7, y1 - 0.8);
        let m = round(l / 11.0).max(1);
        let lm = l / m as f64;
        for q in 0..m {
            let cx = x0 + l * (q as f64 + 0.5) / m as f64 - if east_ { 0.4 } else { 0.0 };
            let w = (lm - 2.4).min(5.4);
            let col = |i: f64| if i < 0.0 { "Cloth" } else { "Canopy" };
            if m > 1 && q != m / 2 { // a planted bed with a tree, and a table beside it
                let (i, cy) = (if q < m / 2 { 1.0 } else { -1.0 }, (yy0 + yy1) / 2.0);
                if yy1 - yy0 > 1.9 { self.bed(cx - i * lm * 0.17 - lm * 0.21, yy0 + 0.35, cx - i * lm * 0.17 + lm * 0.21, yy1 - 0.25, z + 0.02) } else { self.table(cx - i * lm * 0.17, cy, z + 0.02, "Cloth", false) }
                self.table(cx + i * lm * 0.27, cy, z + 0.02, col(if q % 2 == 0 { 1.0 } else { -1.0 }), true);
                continue;
            }
            if yy1 - yy0 < 2.4 { for i in [-1.0, 1.0] { self.table(cx + i * w * 0.3, (yy0 + yy1) / 2.0, z + 0.02, col(i), true) } continue } // too narrow for a pergola
            if m == 1 && lm - w > 5.2 { for i in [-1.0, 1.0] { self.table(cx + i * (w / 2.0 + 1.75), (yy0 + yy1) / 2.0 - 0.2, z + 0.02, col(i), true) } }
            let (d0, d1) = (if yy1 - yy0 > 4.2 { yy0 + (yy1 - yy0) * 0.45 } else { yy0 + 0.5 }, yy1);
            for sx in [-1.0, 1.0] {
                let x = cx + sx * w / 2.0;
                if self.m.mid() { for y in [d0 + 0.15, d1 - 0.15] { self.bo("Trim", x - 0.11, y - 0.11, z, x + 0.11, y + 0.11, z + 2.35, "b") } }
                self.bo("Wood", x - 0.09, d0 - 0.25, z + 2.35, x + 0.09, d1 + 0.1, z + 2.6, "");
            }
            let k = round(w / 0.55).max(5);
            let e = 0.06;
            if !self.m.mid() { self.flat(cx - w / 2.0 - 0.2, d0 - 0.35, cx + w / 2.0 + 0.2, d1 + 0.15, z + 1.4, "Bower") } // slats and the shade between them, in one tone
            else { for i in 0..=k {
                let x = cx - w / 2.0 - 0.2 + (w + 0.4) * i as f64 / k as f64;
                if self.m.near() { self.bo("Wood", x - e, d0 - 0.35, z + 2.6, x + e, d1 + 0.15, z + 2.74, "") } else { self.flat(x - e * 1.3, d0 - 0.35, x + e * 1.3, d1 + 0.15, z + 2.74, "Wood") }
            } }
            for i in [-1.0, 1.0] { self.table(cx + i * w * 0.24, (d0 + d1) / 2.0, z + 0.02, "Cloth", false) }
            if yy1 - yy0 > 4.2 { self.table(cx - w * 0.3, yy0 + 1.2, z + 0.02, "Cloth", true); self.table(cx + w * 0.3, yy0 + 1.2, z + 0.02, "Canopy", true) }
        }
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let p = &Plan::new(lot, m.l);
    m.soft.push("Leaf".into());
    let mut b = B { m, r: Rand::new(5), h: p.h, low: p.low, one: p.floors == 1, doors: vec![], boards: vec![] };
    let mut info = Info::default();
    let fronts = b.walls(p);
    b.roofs(p);
    b.court(p);
    let mut share = p.wb * p.db;
    if p.offices() {
        let (k, more) = (p.kb, (p.ofl - p.floors) as f64 / p.floors as f64);
        let f = p.xs[p.first()];
        let even = |a: f64, b: f64, k: usize| -> Vec<f64> { (0..=k).map(|i| a + (b - a) * i as f64 / k as f64).collect() };
        if p.gr == 1 { b.office(p, f, p.x1, &even(f, p.x1, if p.x1 - f >= 6.6 { 2 } else { 1 }), false, true); share += (p.x1 - f) * (p.yo - p.y0) / p.floors as f64 }
        else if let Some(v) = p.nave {
            for (lo, hi, w) in [(p.x0, p.xs[v], true), (p.xs[v + 1], p.x1, false)] { b.office(p, lo, hi, &even(lo, hi, wing_bays(lo, hi)), w, !w) }
            share += (p.wb - p.wn) * (p.yo - p.y0) * more;
        } else { b.office(p, p.x0, p.x1, &even(p.x0, p.x1, k), true, true); share += p.wb * (p.yo - p.y0) * more }
    }
    b.street(p, &fronts);
    if b.doors.is_empty() { for (_, _, o) in &fronts { if let Some(o) = o.ops.first() { b.doors.push([(o.a + o.b) / 2.0, p.y0]) } } }
    info.doors = std::mem::take(&mut b.doors);
    info.boards = std::mem::take(&mut b.boards);
    info.area = share * p.floors as f64;
    info.pave = 0.06;
    info.foot = crate::Foot { floors: 1, z: FL, each: FL };
    info
}
fn wing_bays(lo: f64, hi: f64) -> usize { round((hi - lo) / 4.6).max(if hi - lo > 6.6 { 2 } else { 1 }) }
/// a bay of the street front: which module, what stands in it, its openings
type Front = (usize, Kind, Holes);
impl B<'_> {
    fn walls(&mut self, p: &Plan) -> Vec<Front> {
        let (n, h, zt) = (p.n, p.h, p.low + UP);
        let (s_, n_) = (south(p.y0), north(p.y1));
        let nave = |i: usize| Some(i) == p.nave;
        let mut fronts = vec![];
        for i in 0..n { if !p.off[i] { let k = p.kind(i); let o = self.module(p, &s_, &p.profs[i], k, i, nave(i), false); fronts.push((i, k, o)) } }
        if p.gr == 3 && p.floors > 1 && p.sh != 3 { // the hall's own gables stand up behind the office terrace
            let pl = south(p.yo);
            for i in 0..n { let f = &p.profs[i]; self.gable(&pl, f, h - 0.1, h + 0.5, 0.5, 0.5, 0.16) }
        }
        for i in 0..n { // the back
            let f = if i < p.ck && p.sh != 3 { vec![[-p.xs[i + 1], p.low], [-p.xs[i], p.low]] } else { flip(&p.profs[i]) };
            self.module(p, &n_, &f, if (i % 2 == 1 || n < 3) && !nave(i) { Kind::Door } else { Kind::Sash }, i, nave(i), false);
        }
        for (pl, sg, j0) in [(east(p.x1), 1.0, if p.off[n - 1] { p.od } else { 0 }), (west(p.x0), -1.0, if p.off[0] { p.od } else { 0 })] {
            for j in j0..p.ny {
                let (a, b) = (p.yb[j], p.yb[j + 1]);
                let f = if p.sh == 3 && !(sg < 0.0 && j == p.ny - 1) { p.wingprof(a, b, if j == j0 && j0 > 0 { 0.5 } else { 0.0 }) } else { vec![[a, p.low], [b, p.low]] };
                self.module(p, &pl, &if sg > 0.0 { f } else { flip(&f) }, if sg > 0.0 && p.gr != 3 && j == p.ny - 2 { Kind::Door } else { Kind::Sash }, j, false, true);
            }
            if p.sh != 3 && !self.m.mid() {
                let (a, b) = if sg > 0.0 { (p.yb[j0], p.y1) } else { (-p.y1, -p.yb[j0]) };
                let f = [[a, p.low], [b, p.low]];
                self.wall(&pl, a, b, &f, &[], 0.0, Some(h));
                self.plinth(&pl, a, b, &[]);
                self.ribbon(&pl, "Trim", &f, 0.42, -0.46, 0.16);
            }
            for j in j0.max(1)..p.ny { if j > j0 || j0 == 0 { self.pier(&pl, sg * p.yb[j], zt, PW, 0.40, true, 0.0) } }
        }
        let front = |i: usize| i < n && !p.off[i];
        for i in 1..n { // piers on the module lines
            let hi = p.nave.map_or(false, |v| i == v || i == v + 1);
            let (z, w, out, back) = if hi { (p.ne + 0.10, 0.96, 0.5, -0.44) } else { (zt, PW, 0.40, 0.0) };
            if (front(i) || front(i - 1)) && (hi || (front(i) && front(i - 1))) { self.pier(&s_, p.xs[i], z, w, out, true, back) }
            self.pier(&n_, -p.xs[i], z, w, out, true, back);
        }
        for (x, sx, o) in [(p.x0, -1.0, p.off[0]), (p.x1, 1.0, p.off[n - 1])] {
            if !o { self.corner(x, p.y0, sx, -1.0, zt, false) }
            self.corner(x, p.y1, sx, 1.0, zt, false);
        }
        fronts
    }
    /// a blind gable over the roofs: wall, coping, ribs
    #[allow(clippy::too_many_arguments)]
    fn gable(&mut self, pl: &Pl, f: &[V2], z0: f64, zr: f64, ea: f64, eb: f64, out: f64) {
        let (a, b) = (f[0][0], f[f.len() - 1][0]);
        let h = self.h;
        self.wall(pl, a, b, f, &[], z0, Some(h));
        self.ribbon(pl, "Trim", f, 0.42, -0.46, out);
        self.ribs(pl, f, a + ea, b - eb, &|_| zr);
    }
    fn roofs(&mut self, p: &Plan) {
        let h = p.h;
        if p.sh != 3 {
            for i in 0..p.n {
                let (j0, cell) = (if p.off[i] { p.od } else { 0 }, i < p.ck);
                let (j1, cut) = (if cell { p.ny - 1 } else { p.ny }, j0 > 0 && !(p.gr == 3 && p.floors > 1));
                if p.sh == 1 { self.tooth(p, p.xs[i], p.xs[i + 1], j0, j1, cut) } else { self.bow(p, p.xs[i], p.xs[i + 1], j0, j1, cut) }
                if cell { self.gable(&north(p.yc), &flip(&p.profs[i]), h, h + 0.4, 0.5, 0.5, 0.14) }
            }
            self.flat(p.x0 + 0.3, p.y0, p.x0 + 0.55, p.y1, h + 0.08, "Pave");
            return;
        }
        let v = p.na;
        let (xa, xc) = (p.xs[v], p.xs[v + 1]);
        for j in 0..p.ny { for (mut x0, mut x1, w) in [(p.x0 + 0.42, xa + 0.05, true), (xc - 0.05, p.x1 - 0.42, false)] {
            if w && j == p.ny - 1 {
                if p.ck == p.na { continue }
                x0 = p.xs[p.ck] + 0.42;
                let f = flip(&p.wingprof(p.yb[j], p.yb[j + 1], 0.0));
                self.gable(&west(p.xs[p.ck]), &f, h, h + 0.35, 0.6, 0.5, 0.14);
            }
            let cut = if w { p.off[0] } else { p.off[p.n - 1] };
            if j < p.od { if w { if cut { x1 = x0 } } else { for i in 0..p.n { if p.off[i] && p.xs[i] > x0 - 1.0 { x1 = x1.min(p.xs[i]) } } } }
            if x1 - x0 > 1.0 { self.wing(p, x0, x1, j, if cut && j == p.od { 0.5 } else { 0.0 }) }
        } }
        self.lantern(p, xa, xc);
        let c = p.xs[p.ck];
        self.bo("Wall", p.x0 + 0.4, p.yc - 0.22, h, c, p.yc + 0.02, h + 0.44, "b");
        self.bo("Trim", p.x0 + 0.4, p.yc - 0.28, h + 0.44, c, p.yc + 0.08, h + 0.56, "");
    }
    /// one tooth across a wing: steep glass to the street, a long metal slope behind it
    fn wing(&mut self, p: &Plan, x0: f64, x1: f64, j: usize, off: f64) {
        let (h, za, zr) = (p.h, p.h + 0.12, p.wt - 0.42);
        let (y0, y1) = (p.yb[j] + off, p.yb[j + 1]);
        let g0 = if j > 0 || off > 0.0 { 0.52 } else { 0.56 };
        let (yr, yl, l) = (y0 + 1.35, y1 - 0.5, x1 - x0);
        let nb = round(l / 5.0).max(1);
        let bays: Vec<f64> = (1..nb).map(|i| l * i as f64 / nb as f64).collect();
        let up = bays.first().map_or(-1.0, |u| u + 0.3);
        if !self.m.mid() { // slope, glass, gutters
            let (y, z) = (yr - 0.1, zr + 0.1);
            let (pl, l_, v) = self.slope([x1, yl, za], [x0, yl, za], [x1, y, z], round(l / 1.3).max(2), &bays);
            self.works(&pl, l_, v, up);
            let g = Pl::new([x0, y0 + g0, h + 0.08], [1.0, 0.0, 0.0], [0.0, y - y0 - g0, z - h - 0.08]);
            self.glazed(&g, l, (y - y0 - g0).hypot(z - h - 0.08), round(l / 5.0).max(1), 4, 0.10, true);
            for q in (0..if l > 3.6 { nb } else { 0 }).step_by(2) { self.vent(x0 + l * (q as f64 + 0.5) / nb as f64, yr + (yl - yr) * 0.26, zr - (zr - za) * 0.26 - 0.25, 0.72, 1.4) }
            self.flat(x0, p.yb[j] + if j == 0 { 0.40 } else { 0.0 }, x1, y0 + g0 + 0.02, h + 0.08, "Roof");
            return self.flat(x0, yl - 0.04, x1, y1 - if j < p.ny - 1 { 0.0 } else { 0.40 }, h + 0.08, "Roof");
        }
        let (pl, l_, v) = self.slope([x1, yl, za], [x0, yl, za], [x1, yr, zr], round(l / 1.3).max(2), &bays);
        for q in (0..if l > 3.6 { nb } else { 0 }).step_by(2) { self.vent(x0 + l * (q as f64 + 0.5) / nb as f64, yr + (yl - yr) * 0.26, zr - (zr - za) * 0.26 - 0.25, 0.72, 1.4) }
        self.works(&pl, l_, v, up);
        self.bo("Roof", x0, yr - 0.24, zr - 0.12, x1, yr + 0.12, zr + 0.14, "");
        let q = [1.35 - g0 - 0.10, zr - h - 0.48];
        let g = Pl::new([x0, y0 + g0, h + 0.40], [1.0, 0.0, 0.0], [0.0, q[0], q[1]]);
        self.glazed(&g, l, q[0].hypot(q[1]), round(l / 5.0).max(1), 4, 0.10, true);
        self.bo("Frame", x0, y0 + g0 - 0.10, h + 0.02, x1, y0 + g0 + 0.10, h + 0.44, "bk");
        self.flat(x0, p.yb[j] + if j == 0 { 0.40 } else { 0.0 }, x1, y0 + g0 + 0.02, h + 0.08, "Roof");
        self.flat(x0, yl - 0.04, x1, y1 - if j < p.ny - 1 { 0.0 } else { 0.40 }, h + 0.08, "Roof");
    }
    /// the lantern hall of shape 3: clerestory over the wings, a long roof, and a glazed monitor along its ridge
    fn lantern(&mut self, p: &Plan, xa: f64, xc: f64) {
        let (h, ze, ny) = (p.h, p.ze, p.ny);
        let (y0, y1, m0, hw) = (p.y0 + 0.42, p.y1 - 0.42, (xa + xc) / 2.0, (p.wn * 0.24).min(2.7));
        let zz = ze + (p.wn / 2.0 + 0.40 - hw) * 0.17;
        let (ll, e) = (y1 - y0, 1.0);
        // the monitor's sides lean in, so that its glass shows from above: height, half width at the top, ridge
        let gh = (0.9 + 0.42 * hw).min(1.95);
        let ht = hw - gh * 0.42;
        let (zt, zp) = (zz + 0.36 + gh, zz + 0.36 + gh + 0.24 + ht * 0.2);
        let (near, mid) = (self.m.near(), self.m.mid());
        for (s, x) in [(1.0, xc), (-1.0, xa)] {
            let (a_, b_) = if s > 0.0 { (y0, y1) } else { (y1, y0) };
            let dir = [0.0, s, 0.0];
            let g = Pl::new([x, a_, 0.0], dir, Z);
            let bays: Vec<f64> = (1..ny).map(|j| if s > 0.0 { p.yb[j] - y0 } else { y1 - p.yb[j] }).collect();
            self.q(&g, "Wall", 0.0, ll, h, h + 2.72, 0.0);
            if mid { self.bx(&g, "Trim", 0.0, ll, h + 2.70, h + 2.90, 0.0, 0.20, "blr") } else { self.q(&g, "Trim", 0.0, ll, h + 2.6, h + 2.88, 0.12) }
            self.glazed(&Pl::new([x + s * 0.02, a_, h + 2.88], dir, Z), ll, 1.22, ny, 6, 0.10, false);
            if mid { for u in &bays { self.bx(&g, "Pier", u - 0.32, u + 0.32, h, h + 4.1, 0.0, 0.26, "btd") } }
            if mid { let (i, o) = (x - s * 0.1, x + s * 0.44); self.bo("Frame", i.min(o), y0, ze - 0.12, i.max(o), y1, ze + 0.08, "") }
            else { self.q(&Pl::new([x + s * 0.44, a_, ze - 0.12], dir, Z), "Frame", 0.0, ll, 0.0, 0.20, 0.0) }
            self.slope([x + s * 0.44, a_, ze + 0.08], [x + s * 0.44, b_, ze + 0.08], [m0 + s * hw, a_, zz + 0.08], ny * 5, &bays);
            // the monitor: a kerb, leaning glass, a cap
            let (l, m1) = (ll - 2.0 * e, m0 + s * hw);
            let k = Pl::new([m1 + s * 0.04, a_ + s * e, zz - 0.1], dir, Z);
            self.q(&k, "Trim", 0.0, l, 0.0, 0.46, 0.0);
            if near { self.flat((m1 - s * 0.1).min(m1 + s * 0.04), y0 + e, (m1 - s * 0.1).max(m1 + s * 0.04), y1 - e, zz + 0.36, "Trim") }
            let c = Pl::new([m1, a_ + s * e, zz + 0.36], dir, [-s * (hw - ht), 0.0, gh]);
            self.glazed(&c, l, gh.hypot(hw - ht), ny, 5, 0.11, true);
            let f = e - 0.22;
            self.q(&Pl::new([m0 + s * (ht + 0.16), a_ + s * f, zt - 0.06], dir, Z), "Frame", 0.0, ll - 2.0 * f, 0.0, 0.30, 0.0);
            if near { self.m.quad("Frame", [m0 + s * (ht - 0.1), a_ + s * f, zt - 0.06], [m0 + s * (ht - 0.1), b_ - s * f, zt - 0.06], [m0 + s * (ht + 0.16), b_ - s * f, zt - 0.06], [m0 + s * (ht + 0.16), a_ + s * f, zt - 0.06]) }
            self.slope([m0 + s * (ht + 0.16), a_ + s * f, zt + 0.24], [m0 + s * (ht + 0.16), b_ - s * f, zt + 0.24], [m0, a_ + s * f, zp], ny * 3, &bays.iter().map(|u| u - f).collect::<Vec<_>>());
        }
        if mid { self.bo("Roof2", m0 - 0.2, y0 + e - 0.24, zp - 0.14, m0 + 0.2, y1 - e + 0.24, zp + 0.12, "b") }
        for y in [y0, y1 - e - 0.1] { self.flat(m0 - hw, y, m0 + hw, y + e + 0.1, zz + 0.08, "Roof2") }
        for (y, s) in [(y0 + e, -1.0), (y1 - e, 1.0)] { // its two ends
            let pl = Pl::new([m0, y, 0.0], [-s, 0.0, 0.0], Z);
            let (z0, z1, g) = (zz + 0.36, zt - 0.06, ht - 0.1);
            self.m.poly("Frame", &[pl.p(-hw - 0.04, zz, 0.0), pl.p(hw + 0.04, zz, 0.0), pl.p(hw, z0, 0.0), pl.p(ht, zt, 0.0), pl.p(-ht, zt, 0.0), pl.p(-hw, z0, 0.0)]);
            self.glass(&pl, -g, g, z0 + 0.12, z1 - 0.1, 0.04, 3, "RoofGlass");
            for u in [-g / 3.0, g / 3.0] { if near { self.bx(&pl, "Frame", u - 0.06, u + 0.06, z0 + 0.12, z1 - 0.1, 0.03, 0.12, "btd") } else if mid { self.q(&pl, "Frame", u - 0.07, u + 0.07, z0 + 0.12, z1 - 0.1, 0.10) } }
            let q = |u: f64, z: f64| pl.p(u, z, 0.22);
            self.m.poly("Frame", &[q(-ht - 0.16, zt - 0.06), q(ht + 0.16, zt - 0.06), q(ht + 0.16, zt + 0.24), q(0.0, zp), q(-ht - 0.16, zt + 0.24)]);
            if near { self.m.quad("Frame", pl.p(-ht - 0.16, zt - 0.06, -0.1), pl.p(ht + 0.16, zt - 0.06, -0.1), q(ht + 0.16, zt - 0.06), q(-ht - 0.16, zt - 0.06)) }
        }
    }
    /// the plant yard on the back corner, with the exclamation mark: chimney, water tank or louvred tower
    fn court(&mut self, p: &Plan) {
        let (h, y1, yc) = (p.h, p.y1, p.yc);
        let (c0, c1) = (p.x0, p.xs[p.ck]);
        self.flat(c0 + 0.4, yc, c1 + if p.sh != 3 { 0.54 } else if p.ck == p.na { 0.1 } else { 0.0 }, y1 - 0.4, h + 0.06, "Pave");
        if p.sh != 3 { // an upstand between the court and the next roof
            self.flat(c1 - 0.56, yc - 0.50, c1 + 0.54, yc + 0.04, h + 0.07, "Pave");
            self.bo("Wall", c1 + 0.20, yc - 0.02, h, c1 + 0.46, y1 - 0.42, h + 0.38, "b");
            self.bo("Trim", c1 + 0.14, yc - 0.02, h + 0.38, c1 + 0.54, y1 - 0.42, h + 0.50, "");
        }
        let ms = ((y1 - yc - 0.7) / 3.7).min((c1 - c0 - 0.7) / 3.7).min(1.0).max(0.55);
        let (px, py) = (c0 + ((c1 - c0) * 0.42).min(3.1), (yc + y1) / 2.0 - 0.1);
        let sq = |b: &mut Self, m: &str, r: f64, z0: f64, z1: f64, skip: &str| b.bo(m, px - r, py - r, z0, px + r, py + r, z1, skip);
        match p.sh {
            1 => {
                let top = h + 2.5 + (9.0 + (p.w * 0.05).min(4.0)) * ms;
                let r = 1.15 * ms;
                let n = self.m.pick(12, 8, 6);
                sq(self, "Trim", 1.6 * ms, h, h + 0.5, "b");
                sq(self, "Wall", 1.4 * ms, h + 0.5, h + 2.2, "b");
                sq(self, "Trim", 1.55 * ms, h + 2.2, h + 2.5, "");
                let (f, z0) = (|t: f64| r * (1.0 - 0.30 * t), h + 2.5);
                let z = |t: f64| z0 + (top - z0) * t;
                self.stack("Wall", &[[f(0.0), z0], [f(0.8), z(0.8)]], n, false, px, py, 0.0);
                for t in [0.0, 0.8] { if t == 0.0 && !self.m.mid() { continue } self.stack("Trim", &[[f(t) + 0.10, z(t)], [f(t) + 0.10, z(t) + 0.38]], n, true, px, py, 0.0) }
                self.stack("Door", &[[f(0.8), z(0.8) + 0.38], [f(0.94), z(0.94)]], n, false, px, py, 0.0);
                let q = f(0.94);
                self.stack("Trim", &[[q + 0.05, z(0.94)], [q + 0.22, z(0.96)], [q + 0.22, z(1.0)], [q - 0.12, z(1.0)], [q - 0.12, z(1.0) - 0.02]], n, false, px, py, 0.0);
                self.m.poly("Dark", &ring(px, py, z(1.0) - 0.02, q - 0.12, n, 0.0));
            }
            2 => {
                let (r, z0, lg) = (1.75 * ms, h + 4.6, 1.35 * ms);
                let z1 = z0 + 3.5 * ms.max(0.8);
                for sx in [-1.0, 1.0] { for sy in [-1.0, 1.0] {
                    let (x, y) = (px + sx * lg, py + sy * lg);
                    self.bo("Trim", x - 0.3, y - 0.3, h, x + 0.3, y + 0.3, h + 0.35, "b");
                    self.bo("Dark", x - 0.12, y - 0.12, h + 0.3, x + 0.12, y + 0.12, z0 - 0.25, "b");
                } }
                for q in [h + 1.6, h + 3.1] { for s in [-1.0, 1.0] {
                    self.bo("Dark", px - lg, py + s * lg - 0.06, q, px + lg, py + s * lg + 0.06, q + 0.14, "");
                    self.bo("Dark", px + s * lg - 0.06, py - lg, q, px + s * lg + 0.06, py + lg, q + 0.14, "");
                } }
                if self.m.l == 2 { for s in [-1.0, 1.0] { for (q, pl) in [south(py - lg - 0.12), east(px + lg + 0.12), north(py + lg + 0.12), west(px - lg - 0.12)].iter().enumerate() { // its legs, flat
                    let c = [px, py, -px, -py][q] + s * lg;
                    self.q(pl, "Dark", c - 0.30, c + 0.30, h, z0, 0.0);
                    self.q(pl, "Dark", c + 0.30, c - 0.30, h, z0, 0.0);
                } } }
                let n = self.m.pick(14, 10, 6);
                sq(self, "Dark", r, z0 - 0.28, z0, "");
                self.stack("Wood", &[[r, z0], [r * 0.97, z1]], n, false, px, py, 0.0);
                if self.m.near() { for t in [0.12, 0.38, 0.64, 0.9] { let z = z0 + (z1 - z0) * t; self.stack("Dark", &[[r + 0.03, z], [r + 0.03, z + 0.1]], n, false, px, py, 0.0) } }
                let mut q = ring(px, py, z1 - 0.02, r + 0.2, n, 0.0);
                q.reverse();
                self.m.poly("Canopy", &q);
                self.stack("Canopy", &[[r + 0.2, z1 - 0.02], [r + 0.2, z1 + 0.1], [0.18, z1 + 1.25], [0.18, z1 + 1.5]], n, true, px, py, 0.0);
            }
            _ => {
                let a = 1.9 * ms;
                let (zt, lw, cu, cw) = (h + 8.4, a * 0.5, a * 0.76, a * 0.16);
                sq(self, "Trim", a + 0.1, h, h + 0.5, "b");
                for (o, ax) in [([px, py - a, 0.0], [1.0, 0.0, 0.0]), ([px + a, py, 0.0], [0.0, 1.0, 0.0]), ([px, py + a, 0.0], [-1.0, 0.0, 0.0]), ([px - a, py, 0.0], [0.0, -1.0, 0.0])] {
                    let pl = Pl::new(o, ax, Z);
                    self.wall(&pl, -a, a, &[[-a, zt], [a, zt]], &[Op::new(-lw, lw, h + 5.3, h + 7.4)], h + 0.4, None);
                    let d = if self.m.mid() { -0.3 } else { 0.05 };
                    self.q(&pl, "Dark", -lw, lw, h + 5.3, h + 7.4, d);
                    if !self.m.near() { self.bars(&pl, "Frame", -lw, lw, h + 5.3, h + 7.4, d + 0.08, (0, 0.0), (5, 0.30)) }
                    else { for i in 0..5 { let z = h + 5.4 + i as f64 * 0.42; self.bx(&pl, "Frame", -lw, lw, z, z + 0.22, -0.28, -0.06, "blr") } }
                    for u in [-cu, cu] { self.bx(&pl, "Pier", u - cw, u + cw, h + 0.5, zt - 0.3, 0.0, 0.12, "btd") }
                    self.bx(&pl, "Trim", -a - 0.2, a + 0.2, zt - 0.3, zt, 0.0, 0.22, "b");
                }
                let e = a + 0.45 * ms;
                sq(self, "Trim", e, zt, zt + 0.18, "");
                let q = rect(px - e, py - e, px + e, py + e);
                for i in 0..4 { self.m.poly("Canopy", &[at(q[i], zt + 0.18), at(q[(i + 1) % 4], zt + 0.18), [px, py, zt + 2.6]]) }
            }
        }
        let k = (((c1 - px - 3.2) / 2.2) as i64).max(1);
        for i in 0..k { let x = px + 3.1 + i as f64 * 2.2; if x < c1 - 1.0 { self.vent(x, py - 0.9, h + 0.06, 0.5, 1.5) } }
        if c1 - px > 4.6 && y1 - py > 2.2 {
            let x1 = (c1 - 0.8).min(px + 6.0);
            self.bo("Canopy", px + 2.5, py + 0.5, h + 0.06, x1, py + 1.7, h + 1.1, "b");
            if self.m.near() { for i in 0..((x1 - px - 2.7) / 0.55) as i64 { let x = px + 2.7 + i as f64 * 0.55; self.bo("Frame", x, py + 0.42, h + 0.2, x + 0.25, py + 0.5, h + 0.95, "b") } }
        }
    }
    // ------------------------------------------------------------ the street
    fn street(&mut self, p: &Plan, fronts: &[Front]) {
        let (w, d, x0, x1, yf) = (p.w, p.d, p.x0, p.x1, p.yf);
        let (s_, fy, yy) = (south(p.y0), -d / 2.0, p.y0);
        self.flat(-w / 2.0, fy, w / 2.0, -fy, 0.06, "Pave");
        self.q(&south(fy), "Pave", -w / 2.0, w / 2.0, 0.0, 0.06, 0.0);
        self.q(&east(w / 2.0), "Pave", fy, -fy, 0.0, 0.06, 0.0);
        let mut tn = 0;
        let docks: Vec<usize> = fronts.iter().filter(|f| f.1 == Kind::Dock).map(|f| f.0).collect();
        let kind = |i: usize| fronts.iter().find(|f| f.0 == i).map(|f| f.1);
        for (i, kd, ho) in fronts {
            let (i, kd) = (*i, *kd);
            let (a, b) = (p.xs[i], p.xs[i + 1]);
            if kd == Kind::Dock { self.dock(p, &s_, a, b, docks[0] == i, docks[docks.len() - 1] == i) }
            let mut gr: Vec<&Op> = ho.ops.iter().zip(&ho.fill).filter(|(o, f)| matches!(f, Fill::Door | Fill::Sash { .. } | Fill::Shop { .. } | Fill::Stall) && o.z < 1.2).map(|q| q.0).collect();
            gr.sort_by(|a, b| a.a.partial_cmp(&b.a).unwrap());
            if kd == Kind::Shop {
                for (q, o) in gr.iter().enumerate() { self.awning(&s_, o.a - 0.12, o.b + 0.12, 3.58, 1.6, if (i + q) % 2 == 0 { "Canopy" } else { "Cloth" }) }
                let mut u = a + 1.7;
                while u < b - 1.2 { self.table(u, yy - 2.65, 0.06, if tn % 4 != 0 { "Cloth" } else { "Canopy" }, tn % 2 == 0); tn += 1; u += 3.7 }
            }
            if p.gr == 2 && i > 0 { // trees on the pier lines, but none beside the way in
                let near = i == p.ent || i == p.ent + 1;
                let e = if near { 0.42 } else { 0.55 };
                self.planter(a - e, fy + 0.30, a + e, fy + 1.10, 0.05, 0.6, if near { 0.42 } else { 0.7 }, !near, "Trim", None);
                self.blade(&s_, a, 2.95, 3.65, 0.52, 1.22, false);
            }
            if kd == Kind::Gate && p.gr == 3 {
                for u in [a, b] { let u = u.max(a + 1.0).min(b - 1.0); self.planter(u - 0.6, yy - 1.5, u + 0.6, yy - 0.6, 0.05, 0.7, 1.2, b - a > 6.0, "Trim", None) }
                if p.offices() { for (pl, s) in [(west(a), -1.0), (east(b), 1.0)] { // the lantern front stands proud of the offices
                    let (q0, q1) = { let (a, b) = (s * yy, s * (yf + 0.5)); (a.min(b), a.max(b)) };
                    self.q(&pl, "Wall", q0, q1, 0.0, p.h, 0.0);
                    self.bx(&pl, "Trim", q0, q1, 0.0, 0.62, 0.0, 0.07, "bd");
                } }
            }
            if kd == Kind::Door {
                for o in &gr {
                    if o.z > 0.5 { continue }
                    if p.s > 2.5 { for u in [o.a, o.b] { self.flat(u - 0.09, fy + 0.35, u + 0.09, yy - 0.3, 0.09, "Cloth") } }
                    self.flat(o.a - 0.09, fy + 0.17, o.b + 0.09, fy + 0.35, 0.09, "Cloth");
                }
                let a = if i > 0 && kind(i - 1) == Some(Kind::Dock) { a + 1.5 } else { a }; // (clear of the dock and its canopy)
                if x0 + 1.0 < a && a < x1 - 1.0 && p.wb > 14.0 { self.planter(a - 0.42, yy - 1.45, a + 0.42, yy - 0.5, 0.05, 0.7, 0.7, true, "Trim", None) }
            }
            if kd != Kind::Dock { for u in [a, b] {
                let next = kind(i + 1).map_or(false, |k| k != Kind::Dock);
                if x0 + 1.0 < u && u < x1 - 1.0 && (u == a || !next) && !(i + 1 < p.n && p.off[i + 1] && u == b) { self.lamp(&south(yy - 0.40), u, 2.4) }
            } }
        }
        self.planter(-w / 2.0 + 0.15, fy + 0.15, -w / 2.0 + 1.35, fy + 1.35, 0.05, 0.6, 1.2, true, "Trim", None);
        if p.gr == 2 { self.planter(w / 2.0 - 1.35, fy + 0.15, w / 2.0 - 0.15, fy + 1.35, 0.05, 0.6, 1.2, true, "Trim", None) }
        if !p.offices() { return }
        if p.gr == 1 {
            let x0 = p.xs[p.first()];
            if x1 - x0 < 6.6 { self.planter(x1 - 1.0, yf - 1.5, x1 - 0.2, yf - 0.7, 0.05, 0.5, 0.5, false, "Trim", None) }
            else { self.planter((x0 + x1) / 2.0 + 0.35, yf - 1.5, x1 - 0.55, yf - 0.55, 0.05, 0.45, 0.62, true, "Trim", None) }
            return;
        }
        // hedges and benches take turns; the door bay stays clear
        let mut bays: Vec<(f64, f64, usize)> = vec![];
        if let Some(v) = p.nave {
            for (lo, hi) in [(x0, p.xs[v]), (p.xs[v + 1], x1)] {
                let k = wing_bays(lo, hi);
                for i in 0..k { bays.push((lo + (hi - lo) * i as f64 / k as f64, lo + (hi - lo) * (i + 1) as f64 / k as f64, if hi == x1 { i } else { k - 1 - i } + 1)) }
            }
        } else {
            let (k, e) = (p.kb, (p.kb / 2) as i64 - 1);
            for i in 0..k { if i as i64 != e { bays.push((x0 + p.wb * i as f64 / k as f64, x0 + p.wb * (i + 1) as f64 / k as f64, (i as i64 - e).unsigned_abs() as usize)) } }
        }
        for (u0, u1, i) in bays {
            let c = (u0 + u1) / 2.0;
            if u1 - u0 < 3.6 { self.planter(c - 0.5, yf - 1.45, c + 0.5, yf - 0.65, 0.05, 0.55, 0.5, false, "Trim", None); continue }
            if i % 2 == 1 {
                let e = ((u1 - u0) / 2.0 - 0.9).min(1.1);
                self.bench(c - e, c + e, yf - 1.0, 0.05);
                for u in [u0 + 0.45, u1 - 0.45] { self.planter(u - 0.4, yf - 1.45, u + 0.4, yf - 0.65, 0.05, 0.55, 0.5, false, "Trim", None) }
            } else { self.planter(u0 + 0.5, yf - 1.5, u1 - 0.5, yf - 0.55, 0.05, 0.45, 0.62, true, "Trim", Some(if c > 0.0 { 0 } else { -1 })) }
        }
    }
    /// a raised loading dock with bumpers and steps, under one long canopy
    fn dock(&mut self, p: &Plan, s_: &Pl, a: f64, b: f64, first: bool, last: bool) {
        let ends = format!("{}{}", if first { "" } else { "l" }, if last { "" } else { "r" });
        let (e0, e1) = (a + if first { 0.9 } else { 0.0 }, b - if last { 1.7 } else { 0.0 });
        self.bx(s_, "Trim", e0, e1, 0.0, 1.0, 0.36, 2.1, &format!("bd{ends}"));
        self.bx(s_, "Trim", a + 0.4, b - 0.4, 0.0, 1.0, 0.0, 0.4, "bd");
        self.bx(s_, "Canopy", e0, e1, 0.80, 0.96, 2.1, 2.14, "blr");
        let mut u = a + 1.2;
        while u < b - 1.9 && self.m.near() { self.bx(s_, "Dark", u, u + 0.3, 0.2, 0.78, 2.1, 2.24, "b"); u += 1.25 }
        if last { for q in 0..5 { let u = b - 1.7 + q as f64 * 0.3; self.bx(s_, "Trim", u, u + 0.3, 0.0, 1.0 - (q + 1) as f64 * 0.17, 0.36, 1.6, "bd") } }
        let zc = if p.floors == 1 { 3.62 } else { 3.5 };
        let (c0, c1) = (a + if first { 0.25 } else { 0.0 }, b - if last { 0.25 } else { 0.0 });
        // a canopy of ribbed metal, pale underneath, and a deep front edge that carries a board
        let y = p.y0 - 0.3;
        let top = Pl::new([c1, y, zc + 0.12], [-1.0, 0.0, 0.0], [0.0, -1.0, 0.0]);
        self.q(&top, "Canopy", 0.0, c1 - c0, 0.0, 2.3, 0.0);
        if self.m.near() {
            let n = round((c1 - c0) / 0.9).max(2);
            for i in 1..n { let u = (c1 - c0) * i as f64 / n as f64; self.bx(&top, "Canopy", u - 0.05, u + 0.05, 0.0, 2.3, 0.0, 0.09, "btd") }
            self.q(&Pl::new([c0, y, zc + 0.04], [1.0, 0.0, 0.0], [0.0, -1.0, 0.0]), "Frame", 0.0, c1 - c0, 0.0, 2.3, 0.0);
        }
        let (z0, z1) = (zc - 0.16, zc + 0.30);
        if self.m.mid() { self.bx(s_, "Canopy", c0, c1, z0, z1, 2.6, 2.68, &ends) } else { self.q(s_, "Canopy", c0, c1, z0, z1, 2.68); self.q(s_, "Canopy", c1, c0, z0, z1, 2.68) }
        self.board(s_, (c0 + c1) / 2.0, (z0 + z1) / 2.0, ((b - a) * 0.5).min(3.6), 0.36, 2.71);
        for (u, k) in [(c0 + 0.04, first), (c1 - 0.04, last)] { if k { self.bx(s_, "Canopy", u - 0.04, u + 0.04, zc - 0.16, zc + 0.30, 0.3, 2.6, "") } }
        for q in 0..3 { let u = a + (b - a) * (q as f64 + 0.5) / 3.0; self.bx(s_, "Frame", u - 0.07, u + 0.07, zc - 0.18, zc, 0.0, 2.55, "") }
    }
}
