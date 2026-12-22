//! STACKED HOUSES, after 56 Leonard Street, New York (Herzog & de Meuron, 2017): glass houses on pale slabs. Big slides
//! at the foot, a calm shaft with balconies climbing round it, a ragged pile of terraces at the top, an open white frame
//! on the last house. One shape, one street level.
//! The tower is a stack of houses, each a number of floors on a plan of one to three rectangles. One bay grid serves them
//! all, so a house that slides still lines up with the next. What a roof leaves open under the next house is a terrace.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Info, Lot};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// slab edge in front of the glass
const LED: f64 = 0.42;
const LOB: i32 = 3;
const UP: V3 = [0.0, 0.0, 1.0];
/// x0, y0, x1, y1
type Box4 = [f64; 4];
/// a plan that covers nothing
const NONE: Box4 = [999.0, 999.0, 1000.0, 1000.0];
/// First floor, floor after the last, plan.
struct House { f0: i32, f1: i32, plan: Vec<Box4> }
/// h = its height, x y = half the lot, nx ny mx my = the bay grid, low and top = the floors where the calm shaft begins and
/// ends; lean = so big or tall that its rails, thin mullions, plants and balconies have fewer faces;
/// huge = the few above that again (45 x 45 m and 80 floors), whose shrubs, boards and rail caps lose a little more.
struct T<'a> { m: &'a mut Mesh, rnd: Rand, h: f64, x: f64, y: f64, nx: i32, ny: i32, mx: f64, my: f64, slim: bool, lean: bool, huge: bool, g: Vec<House>, low: i32, top: i32 }

fn v3(p: V2) -> V3 { [p[0], p[1], 0.0] }
fn inside(rs: &[Box4], p: V2) -> bool { rs.iter().any(|r| r[0] < p[0] && p[0] < r[2] && r[1] < p[1] && p[1] < r[3]) }
fn uniq(mut v: Vec<f64>) -> Vec<f64> {
    v.sort_by(f64::total_cmp);
    let mut o: Vec<f64> = vec![];
    for a in v { if o.last().is_none_or(|l| a - l > 1e-3) { o.push(a) } }
    o
}
fn lines(rs: &[&[Box4]], k: usize) -> Vec<f64> { uniq(rs.iter().flat_map(|r| r.iter()).flat_map(|r| [r[k], r[k + 2]]).collect()) }
/// a without b, as few rectangles
fn region(a: &[Box4], b: &[Box4]) -> Vec<Box4> {
    let (xs, ys) = (lines(&[a, b], 0), lines(&[a, b], 1));
    let (mut act, mut out): (Vec<[f64; 3]>, Vec<Box4>) = (vec![], vec![]); // act: x0, x1, where it began
    for y in ys.windows(2) {
        let mut runs: Vec<V2> = vec![];
        for x in xs.windows(2) {
            let c = [(x[0] + x[1]) / 2.0, (y[0] + y[1]) / 2.0];
            if !inside(a, c) || inside(b, c) { continue }
            match runs.last_mut() { Some(r) if (r[1] - x[0]).abs() < 1e-6 => r[1] = x[1], _ => runs.push([x[0], x[1]]) }
        }
        let new = runs.iter().map(|r| match act.iter().position(|q| q[0] == r[0] && q[1] == r[1]) { Some(i) => act.remove(i), None => [r[0], r[1], y[0]] }).collect();
        out.extend(act.iter().map(|q| [q[0], q[2], q[1], y[0]]));
        act = new;
    }
    out.extend(act.iter().map(|q| [q[0], q[2], q[1], ys[ys.len() - 1]]));
    out
}
/// The outlines of a plan, counter-clockwise. Where two parts touch at a corner only, each keeps its own.
fn loops(a: &[Box4]) -> Vec<Vec<V2>> {
    type C = (i32, i32);
    let (xs, ys) = (lines(&[a], 0), lines(&[a], 1));
    let (ni, nj) = (xs.len() as i32 - 1, ys.len() as i32 - 1);
    let full = |i: i32, j: i32| i >= 0 && i < ni && j >= 0 && j < nj && inside(a, [(xs[i as usize] + xs[i as usize + 1]) / 2.0, (ys[j as usize] + ys[j as usize + 1]) / 2.0]);
    let mut e: Vec<(C, C)> = vec![];
    for i in 0..ni { for j in 0..nj {
        if !full(i, j) { continue }
        if !full(i, j - 1) { e.push(((i, j), (i + 1, j))) }
        if !full(i + 1, j) { e.push(((i + 1, j), (i + 1, j + 1))) }
        if !full(i, j + 1) { e.push(((i + 1, j + 1), (i, j + 1))) }
        if !full(i - 1, j) { e.push(((i, j + 1), (i, j))) }
    } }
    let mut out = vec![];
    while !e.is_empty() {
        let (s, mut p) = e.remove(0);
        let (mut l, mut was) = (vec![s], s);
        while p != s {
            l.push(p);
            let left = |q: &(C, C)| q.0 == p && (p.0 - was.0) * (q.1 .1 - p.1) - (p.1 - was.1) * (q.1 .0 - p.0) > 0;
            let Some(i) = e.iter().position(left).or_else(|| e.iter().position(|q| q.0 == p)) else { break };
            was = p;
            p = e.remove(i).1;
        }
        let p: Vec<V2> = l.iter().map(|c| [xs[c.0 as usize], ys[c.1 as usize]]).collect();
        let n = p.len();
        out.push((0..n).filter(|&k| { let (a, b, c) = (p[(k + n - 1) % n], p[k], p[(k + 1) % n]); ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])).abs() > 1e-6 }).map(|k| p[k]).collect());
    }
    out
}
/// A ring moved in by g.
fn off(l: &[V2], g: f64) -> Vec<V2> {
    let n = l.len();
    (0..n).map(|k| {
        let (a, b, c) = (l[(k + n - 1) % n], l[k], l[(k + 1) % n]);
        let (s, t) = (norm([b[1] - a[1], a[0] - b[0], 0.0]), norm([c[1] - b[1], b[0] - c[0], 0.0]));
        [b[0] - g * (s[0] + t[0]), b[1] - g * (s[1] + t[1])]
    }).collect()
}
fn area(a: &[Box4]) -> f64 { region(a, &[NONE]).iter().map(|r| (r[2] - r[0]) * (r[3] - r[1])).sum() }

impl T<'_> {
    /// A rectangle given in shares of the lot (-1 to 1), snapped to half bays.
    fn r(&self, x0: f64, y0: f64, x1: f64, y1: f64) -> Box4 {
        let s = |v: f64, n: i32, m: f64, l: f64| round_even((v + 1.0) / 2.0 * n as f64 * 2.0) / 2.0 * m - l;
        [s(x0, self.nx, self.mx, self.x), s(y0, self.ny, self.my, self.y), s(x1, self.nx, self.mx, self.x), s(y1, self.ny, self.my, self.y)]
    }
    fn stack(&mut self, n: i32) {
        let lobby = vec![self.r(-1.0, -0.82, 0.80, 1.0), self.r(-1.0, -1.0, -0.42, 0.0), self.r(0.0, 0.36, 1.0, 1.0)]; // wings reach the street, entrances sit in the recesses
        let mut s = vec![(LOB, lobby.clone()), (2, lobby), (2, vec![self.r(-0.76, -1.0, 1.0, 0.72), self.r(-0.5, 0.0, 0.6, 0.9)]), (2, vec![self.r(-1.0, -0.64, 0.62, 1.0)]), (2, vec![self.r(-0.75, -0.95, 0.95, 0.62)])];
        if n >= 40 { s.push((3, vec![self.r(-1.0, -0.80, 0.76, 0.95)])) }
        self.low = s.iter().map(|q| q.0).sum();
        // the pile at the top: boxes turned by a quarter and slid, left and right in turn, so the outline is ragged from every side
        let pile = [[-0.86, -1.0, 1.0, 0.72], [-1.0, -0.80, 0.40, 1.0], [-0.25, -0.62, 1.0, 1.0], [-1.0, -1.0, 0.30, 0.36], [-0.50, -0.84, 0.92, 0.45], [-0.98, -0.55, 0.06, 0.62], [-0.42, -0.40, 0.55, 0.60]];
        let fl = if n < 40 { [1, 1, 2, 1, 2, 1, 1] } else if n < 55 { [2, 2, 2, 1, 2, 1, 2] } else { [3, 2, 3, 1, 2, 1, 2] };
        self.top = n - fl.iter().sum::<i32>();
        // the calm shaft: houses of about five floors with insets in bays
        let nm = (self.top - self.low).max(0);
        let k = (round_even(nm as f64 / 5.0) as i32).max(2);
        let seq = [[0.0, 1.0, 1.0, 0.25], [1.0, 0.25, 0.25, 1.0], [0.25, 0.75, 1.0, 0.25], [1.0, 1.0, 0.0, 0.5]];
        for i in 0..k {
            let q = seq[i as usize % 4];
            s.push((nm * (i + 1) / k - nm * i / k, vec![[-self.x + q[0] * self.mx, -self.y + q[1] * self.my, self.x - q[2] * self.mx, self.y - q[3] * self.my]]))
        }
        for (f, p) in fl.iter().zip(pile) { s.push((*f, vec![self.r(p[0], p[1], p[2], p[3])])) }
        let mut f = 0;
        for (c, plan) in s { if c > 0 { self.g.push(House { f0: f, f1: f + c, plan }); f += c } }
    }
    // ------------------------------------------------------------------ parts
    fn flat(&mut self, mat: &str, r: &Box4, z: f64, up: bool) {
        let (a, b, c, d) = ([r[0], r[1], z], [r[2], r[1], z], [r[2], r[3], z], [r[0], r[3], z]);
        if up { self.m.quad(mat, a, b, c, d) } else { self.m.quad(mat, d, c, b, a) }
    }
    fn band(&mut self, mat: &str, l: &[V2], z0: f64, z1: f64) {
        for i in 0..l.len() { let (a, b) = (l[i], l[(i + 1) % l.len()]); self.m.quad(mat, at(a, z0), at(b, z0), at(b, z1), at(a, z1)) }
    }
    fn ledge(&mut self, mat: &str, l: &[V2], g: &[V2], z: f64, up: bool) {
        for i in 0..l.len() {
            let j = (i + 1) % l.len();
            let q = [at(l[i], z), at(l[j], z), at(g[j], z), at(g[i], z)];
            if up { self.m.quad(mat, q[0], q[1], q[2], q[3]) } else { self.m.quad(mat, q[3], q[2], q[1], q[0]) }
        }
    }
    /// The edge of a floor slab in front of the glass: its face and its top; from afar one slope from the foot of the one to
    /// the back of the other, which hides as much.
    fn edge(&mut self, l: &[V2], p: &[V2], z0: f64, z1: f64) {
        if self.m.mid() { self.band("Slab", l, z0, z1); return self.ledge("Slab", l, p, z1, true) }
        for i in 0..l.len() { let j = (i + 1) % l.len(); self.m.quad("Slab", at(l[i], z0), at(l[j], z0), at(p[j], z1), at(p[i], z1)) }
    }
    /// A box on a wall: c = the middle of its foot, d along the wall, o out of it.
    #[allow(clippy::too_many_arguments)]
    fn ob(&mut self, mat: &str, c: V2, z: f64, d: V2, w: f64, dep: f64, h: f64, skip: &str) {
        self.m.obox(mat, at(c, z), v3(d), [-d[1], d[0], 0.0], UP, w, dep, h, skip)
    }
    /// A frosted glass rail between plan points, outside on the right hand. Further off two faces.
    fn rail(&mut self, a: V2, b: V2, z: f64) {
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        if l < 0.3 { return }
        let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        if !self.m.near() {
            self.m.quad("Rail", at(a, z), at(b, z), at(b, z + 1.05), at(a, z + 1.05));
            return self.m.quad("Rail", at(b, z), at(a, z), at(a, z + 1.05), at(b, z + 1.05));
        }
        let c = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
        if self.lean {
            self.ob("Rail", c, z, d, l, 0.05, if self.huge { 1.07 } else { 1.0 }, "btlr");
            return self.ob("Metal", c, z + 1.0, d, l, 0.12, 0.07, if self.huge { "fbklr" } else { "bklr" });
        }
        self.ob("Rail", c, z, d, l, 0.05, 1.0, "bt");
        self.ob("Metal", c, z + 1.0, d, l, 0.12, 0.07, "b");
    }
    /// An upright on the glass; further off a ridge, as wide and as deep from any side, with two faces.
    #[allow(clippy::too_many_arguments)]
    fn fin(&mut self, mat: &str, c: V2, z0: f64, z1: f64, d: V2, w: f64, dep: f64) {
        if self.m.near() && !(self.lean && mat == "Metal") { return self.ob(mat, c, z0, d, w, dep, z1 - z0, "bkt") }
        let (p, q, t) = ([c[0] - d[0] * w / 2.0, c[1] - d[1] * w / 2.0], [c[0] + d[1] * dep / 2.0, c[1] - d[0] * dep / 2.0], [c[0] + d[0] * w / 2.0, c[1] + d[1] * w / 2.0]);
        self.m.quad(mat, at(p, z0), at(q, z0), at(q, z1), at(p, z1));
        self.m.quad(mat, at(q, z0), at(t, z0), at(t, z1), at(q, z1));
    }
    /// A round clump of leaves. Every level draws its random numbers; further off only trees are shown (`keep`), without
    /// their undersides, from afar with half as many sides.
    #[allow(clippy::too_many_arguments)]
    fn blob(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64, mat: &str, n: usize, keep: bool) {
        let a0 = self.rnd.random() * 6.0;
        let mut rg: Vec<Vec<V3>> = [(0.72, 0.05), (1.0, 0.5), (0.62, 0.88)].iter().map(|&(q, t)| (0..n).map(|i| {
            let a = a0 + 2.0 * PI * i as f64 / n as f64;
            let (u, v) = (self.rnd.uniform(0.85, 1.12), self.rnd.uniform(0.85, 1.12));
            [x + a.cos() * r * q * u, y + a.sin() * r * q * v, z + h * t]
        }).collect()).collect();
        if !self.m.near() && !keep { return }
        if !self.m.near() || self.lean && !keep { rg.remove(0); }
        if self.huge && !keep { for r in rg.iter_mut() { r.remove(2); } }
        if self.m.l == 2 { for r in rg.iter_mut() { *r = r.iter().step_by(2).copied().collect() } }
        let n = rg[0].len();
        for w in rg.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, w[0][i], w[0][j], w[1][j], w[1][i]) } }
        self.m.poly(mat, &rg[rg.len() - 1]);
    }
    fn tree(&mut self, x: f64, y: f64, z: f64) {
        let h = self.rnd.uniform(1.5, 1.9);
        if self.m.near() { self.m.prism("Bark", &[0.0f64, 2.1, 4.2].map(|t| [x + t.cos() * 0.09, y + t.sin() * 0.09]), z, z + h, None, None) }
        self.blob(x, y, z + h - 0.4, 1.15, 1.7, "Leaf", 7, true);
        self.blob(x + 0.5, y - 0.35, z + h - 0.1, 0.75, 1.1, "Leaf2", 6, self.m.mid());
    }
    /// Which way a wall runs on the bay grid: axis, bay, half the lot, number of bays.
    fn grid(&self, d: V2) -> (usize, f64, f64, i32) { if d[0].abs() > 0.5 { (0, self.mx, self.x, self.nx) } else { (1, self.my, self.y, self.ny) } }
    /// Floor to ceiling glass with pale fins on the bay grid and thin mullions between.
    fn wall(&mut self, l: &[V2], z0: f64, z1: f64, pale: bool) -> Vec<V2> {
        let p = off(l, LED);
        for e in edges(&p) {
            let (a, d, len) = (e.a, e.d, e.l);
            let b = [a[0] + d[0] * len, a[1] + d[1] * len];
            let (g0, g1) = if self.m.l == 2 { (z0 - 0.3, z1 + 0.5) } else { (z0, z1) }; // (from afar its slabs have no undersides)
            self.m.quad_uv("Glass", at(a, g0), at(b, g0), at(b, g1), at(a, g1), [[0.0, g0], [len, g0], [len, g1], [0.0, g1]], [len, self.h]);
            if self.m.l == 2 && !(pale && (!self.lean || z0 > self.top as f64 * FL)) { continue }
            let (ax, m, half, n) = self.grid(d);
            for q in 0..=2 * n {
                let u = (q as f64 * m / 2.0 - half - a[ax]) * d[ax];
                if u < 0.5 || u > len - 0.5 { continue }
                let c = [a[0] + d[0] * u, a[1] + d[1] * u];
                if self.m.l == 2 { // a flat strip, as broad as the fin and its side look together
                    if q % 2 != 0 { continue }
                    let (w, o) = (0.2, [d[1] * 0.1, -d[0] * 0.1]);
                    let (s, t) = ([c[0] - d[0] * w + o[0], c[1] - d[1] * w + o[1]], [c[0] + d[0] * w + o[0], c[1] + d[1] * w + o[1]]);
                    self.m.quad("Slab", at(s, z0), at(t, z0), at(t, z1), at(s, z1))
                } else if q % 2 == 0 && pale { self.fin("Slab", c, z0, z1, d, 0.20, 0.40) }
                else if self.m.near() { self.fin("Metal", c, z0, z1, d, if q % 2 != 0 { 0.07 } else { 0.11 }, 0.2) }
            }
            // corner posts, set back so the corner stays glassy
            self.ob("Metal", [a[0] + d[0] * 0.06, a[1] + d[1] * 0.06], z0, d, 0.10, 0.12, z1 - z0, "bkt");
        }
        p
    }
    /// Some rooms have pale curtains drawn: half bay panels just in front of the glass, never two alike.
    fn blinds(&mut self, l: &[V2], f0: i32, f1: i32) {
        for e in edges(&off(l, LED - 0.03)) {
            let (a, d, o) = (e.a, e.d, e.o);
            let pr = if o[1] > 0.5 || o[0] < -0.5 { 0.05 } else { 0.13 };
            let (ax, m, half, n) = self.grid(d);
            for f in f0..f1 { for q in 0..2 * n {
                let (u, v) = ((q as f64 * m / 2.0 - half - a[ax]) * d[ax], ((q + 1) as f64 * m / 2.0 - half - a[ax]) * d[ax]);
                let (u0, mut u1) = (u.min(v) + 0.2, u.max(v) - 0.2);
                if u0 < 0.2 || u1 > e.l - 0.2 || self.rnd.random() > pr { continue }
                if self.rnd.random() < 0.5 { u1 = u0 + (u1 - u0) * 0.6 }
                if self.m.l == 2 { continue }
                let (z0, z1) = (f as f64 * FL + 0.3, (f + 1) as f64 * FL - 0.5);
                let (s, t) = ([a[0] + d[0] * u0, a[1] + d[1] * u0], [a[0] + d[0] * u1, a[1] + d[1] * u1]);
                self.m.quad("Blind", at(s, z0), at(t, z0), at(t, z1), at(s, z1));
            } }
        }
    }
    /// Boards side by side over a rectangle, laid along its longer side; further off one face.
    fn deck(&mut self, q: Box4, along_x: bool, z: f64) {
        if !self.m.near() { return self.m.bx("DeckF", q[0], q[1], z, q[2], q[3], z + 0.07, "b") }
        let l = if along_x { q[3] - q[1] } else { q[2] - q[0] };
        let k = round_even(l / 0.62).max(1.0);
        let s = l / k;
        let skip = if !self.huge { "b" } else if along_x { "blr" } else { "bfk" }; // (their ends face the planters)
        for i in 0..k as i32 {
            let (a, b) = (i as f64 * s + 0.03, (i + 1) as f64 * s - 0.03);
            if along_x { self.m.bx("Deck", q[0], q[1] + a, z, q[2], q[1] + b, z + 0.07, skip) } else { self.m.bx("Deck", q[0] + a, q[1], z, q[0] + b, q[3], z + 0.07, skip) }
        }
    }
    /// Dress what the house `u` leaves open of the roof `p`: pale edge, timber deck, planters, glass rail.
    fn terrace(&mut self, gi: usize) {
        let (p, u, fl) = (self.g[gi].plan.clone(), self.g[gi + 1].plan.clone(), self.g[gi].f1);
        let z = fl as f64 * FL;
        // where a tree would grow into the houses above
        let shade: Vec<Box4> = self.g.iter().filter(|h| h.f0 > fl && h.f0 < fl + 2).flat_map(|h| h.plan.iter()).chain(u.iter()).map(|r| [r[0] - 1.2, r[1] - 1.2, r[2] + 1.2, r[3] + 1.2]).collect();
        for r in region(&p, &u) {
            let (w, d) = (r[2] - r[0], r[3] - r[1]);
            let bare = w.min(d) < 1.9;
            self.flat(if bare || self.m.l < 2 { "Paving" } else { "DeckP" }, &r, z, true);
            if bare || self.m.l == 2 { continue }
            let lx = w >= d;
            self.deck([r[0] + 0.55, r[1] + 0.55, r[2] - 0.55, r[3] - 0.55], lx, z);
            if w * d > 22.0 && w.min(d) > 2.6 { // loungers
                for i in [-0.5, 0.5] {
                    let (x, y) = ((r[0] + r[2]) / 2.0 + i * if lx { 1.3 } else { 0.2 }, (r[1] + r[3]) / 2.0 + i * if lx { 0.2 } else { 1.3 });
                    let (a, b) = if lx { (0.35, 0.95) } else { (0.95, 0.35) };
                    self.m.bx("Slab", x - a, y - b, z + 0.07, x + a, y + b, z + 0.42, "b");
                }
            }
        }
        for l in loops(&p) { for e in edges(&l) {
            let (a, d, o, len) = (e.a, e.d, e.o, e.l);
            let ax = if d[0].abs() > 0.5 { 0 } else { 1 };
            let mut cuts = vec![0.0, len];
            cuts.extend(u.iter().flat_map(|r| [r[ax], r[ax + 2]]).map(|c| (c - a[ax]) * d[ax]).filter(|c| *c > 0.0 && *c < len));
            let mut runs: Vec<V2> = vec![];
            for c in uniq(cuts).windows(2) {
                let mid = (c[0] + c[1]) / 2.0;
                let q = [a[0] + d[0] * mid - o[0] * 1.2, a[1] + d[1] * mid - o[1] * 1.2];
                if inside(&u, q) || !inside(&p, q) { continue }
                match runs.last_mut() { Some(r) if (r[1] - c[0]).abs() < 1e-6 => r[1] = c[1], _ => runs.push([c[0], c[1]]) }
            }
            for [mut u0, mut u1] in runs {
                if u0 < 0.01 { u0 += 0.16 }
                if u1 > len - 0.01 { u1 -= 0.16 }
                let pt = |u: f64, e: f64| [a[0] + d[0] * u - o[0] * e, a[1] + d[1] * u - o[1] * e];
                self.rail(pt(u0, 0.16), pt(u1, 0.16), z);
                if u1 - u0 < 3.2 { continue }
                let (mut v0, mut v1) = (u0 + 0.5, u1 - 0.5); // planter along the rail
                let ln = v1 - v0;
                let part = if ln > 7.0 { 0.62 } else { 1.0 };
                if self.rnd.random() < 0.5 { v1 = v0 + ln * part } else { v0 = v1 - ln * part }
                let (p0, p1) = (pt(v0, 0.35), pt(v1, 1.15));
                let q = [p0[0].min(p1[0]), p0[1].min(p1[1]), p0[0].max(p1[0]), p0[1].max(p1[1])];
                self.planter(q, z, 0.55, z + 1.22);
                let k = round_even((v1 - v0) / 0.95).max(2.0);
                for i in 0..k as i32 {
                    let c = pt(v0 + (v1 - v0) * (i as f64 + 0.5) / k, 0.76);
                    let h = self.rnd.uniform(0.7, 1.25);
                    let leaf = if self.rnd.random() < 0.6 { "Leaf" } else { "Leaf2" };
                    self.blob(c[0], c[1], z + 0.42, 0.52, h, leaf, 5, false);
                }
                let c = pt(v0 + 1.2, 1.15);
                if ln > 7.0 && !inside(&shade, c) { self.tree(c[0], c[1], z + 0.5) }
            }
        } }
    }
    /// The box plants stand in; further off the plants themselves are one lump on it, up to `top`, from afar only what is seen of it from above.
    fn planter(&mut self, q: Box4, z: f64, h: f64, top: f64) {
        if self.m.l == 2 { return self.flat("LeafF", &q, top - 0.12, true) } // (the rail hides that it hangs in the air)
        self.m.bx("Paving", q[0], q[1], z, q[2], q[3], z + h, if self.m.near() { "b" } else { "bt" });
        if self.m.near() { return }
        let (a, b, z0) = (rect(q[0], q[1], q[2], q[3]), rect(q[0] + 0.15, q[1] + 0.15, q[2] - 0.15, q[3] - 0.15), z + h);
        for i in 0..4 { let j = (i + 1) % 4; self.m.quad("LeafF", at(a[i], z0), at(a[j], z0), at(b[j], top), at(b[i], top)) }
        self.flat("LeafF", &[b[0][0], b[0][1], b[2][0], b[2][1]], top, true);
    }
    fn houses(&mut self) {
        for gi in 1..self.g.len() {
            let (f0, f1, a) = (self.g[gi].f0, self.g[gi].f1, self.g[gi].plan.clone());
            let (z0, z1) = (f0 as f64 * FL, f1 as f64 * FL);
            let pale = f0 >= self.top || f1 <= self.low;
            let far = self.m.l == 2;
            for l in loops(&a) {
                let p = self.wall(&l, z0 + 0.30, z1 - 0.5, pale);
                // floor slab of this house: sits on the roof slab of the one below, so a slide shows both plates
                self.edge(&l, &p, z0, z0 + 0.32);
                for f in f0 + 1..f1 {
                    let z = f as f64 * FL;
                    self.edge(&l, &p, z - 0.26, z + 0.14);
                    if self.m.near() && !self.lean { self.ledge("Soffit", &l, &p, z - 0.26, false) }
                }
                self.band("Slab", &l, z1 - 0.52, z1);
                if !far { self.ledge("Soffit", &l, &p, z1 - 0.52, false) }
                self.blinds(&l, f0, f1);
            }
            let under = if gi > 1 { self.g[gi - 1].plan.clone() } else { vec![NONE] };
            for r in region(&a, &under) { self.flat("Soffit", &r, z0, false) }
            if gi + 1 < self.g.len() { self.terrace(gi) }
        }
    }
    /// Two bays wide, from the house wall out to the lot line; q counts the bays round the lot from its south west corner.
    fn balcony(&mut self, f: i32, q: i32, r: Box4) {
        const E: f64 = 0.35;
        let (x, y, mx, my, nx, ny) = (self.x, self.y, self.mx, self.my, self.nx, self.ny);
        let z = f as f64 * FL;
        let k = |i: i32| i as f64;
        let (a, b, dep, d): (V2, V2, f64, V2) = if q < nx {
            let i = q.min(nx - 2);
            ([(-x + k(i) * mx).max(r[0]), -y - E], [(-x + k(i + 2) * mx).min(r[2]), -y - E], r[1] + y + E, [1.0, 0.0])
        } else if q < nx + ny {
            let i = (q - nx).min(ny - 2);
            ([x + E, (-y + k(i) * my).max(r[1])], [x + E, (-y + k(i + 2) * my).min(r[3])], x + E - r[2], [0.0, 1.0])
        } else if q < 2 * nx + ny {
            let i = (q - nx - ny).min(nx - 2);
            ([(x - k(i) * mx).min(r[2]), y + E], [(x - k(i + 2) * mx).max(r[0]), y + E], y + E - r[3], [-1.0, 0.0])
        } else {
            let i = (q - 2 * nx - ny).min(ny - 2);
            ([-x - E, (y - k(i) * my).min(r[3])], [-x - E, (y - k(i + 2) * my).max(r[1])], r[0] + x + E, [0.0, -1.0])
        };
        if dep < 0.9 { return }
        let o = [d[1], -d[0]];
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        if self.m.l == 2 { // a closed box: an open one would show the backs of its sides. Its lid lies between floor and rail
            let go = |p: V2, z: f64| [p[0] - o[0] * dep, p[1] - o[1] * dep, z];
            let (z0, z1) = (z - 0.26, z + 0.85);
            self.m.quad("BalF", at(a, z0), at(b, z0), at(b, z1), at(a, z1));
            if dep > 1.5 || !self.lean {
                self.m.quad("BalF", go(a, z0), at(a, z0), at(a, z1), go(a, z1));
                self.m.quad("BalF", at(b, z0), go(b, z0), go(b, z1), at(b, z1));
            }
            return self.m.quad("BalT", at(a, z1), at(b, z1), go(b, z1), go(a, z1));
        }
        let c = [(a[0] + b[0]) / 2.0 - o[0] * dep / 2.0, (a[1] + b[1]) / 2.0 - o[1] * dep / 2.0];
        self.ob("Slab", c, z - 0.26, d, l, dep, 0.40, "kb");
        self.ob("Soffit", c, z - 0.26, d, l, dep, 0.40, "kflrt");
        let w = 0.1;
        let (p, q) = ([a[0] + d[0] * w - o[0] * w, a[1] + d[1] * w - o[1] * w], [b[0] - d[0] * w - o[0] * w, b[1] - d[1] * w - o[1] * w]);
        let bk = dep - 0.1;
        self.rail(p, q, z + 0.14);
        self.rail([p[0] - o[0] * bk, p[1] - o[1] * bk], p, z + 0.14);
        self.rail(q, [q[0] - o[0] * bk, q[1] - o[1] * bk], z + 0.14);
    }
    fn balconies(&mut self) {
        let all = 2 * (self.nx + self.ny);
        let nr = round_even(all as f64 / 9.0).max(3.0);
        for gi in 1..self.g.len() {
            let (f0, f1, r) = (self.g[gi].f0, self.g[gi].f1, self.g[gi].plan[0]);
            if f0 < self.low || f1 > self.top { continue }
            for f in f0 + 1..f1 { for i in 0..nr as i32 {
                let q = i as f64 * all as f64 / nr + (f % 2 * 2) as f64 + ((f - self.low) / 5 * 2) as f64;
                self.balcony(f, (q as i32).rem_euclid(all), r)
            } }
        }
    }
    // ------------------------------------------------------------------ street: columns, lobby glass, white sculpted entrances
    fn street(&mut self) -> Vec<V2> {
        let plan = self.g[0].plan.clone();
        let (x, y, zl) = (self.x, self.y, LOB as f64 * FL);
        let l0 = loops(&plan).swap_remove(0);
        // how far back the lobby glass stands; less where a wing is so thin that its two walls would pass each other
        let (rc, wing) = (if self.slim { 1.3 } else { 2.3 }, (plan[1][2] - plan[1][0]).min(plan[2][3] - plan[2][1]));
        let rc = if wing < 2.0 * rc + 0.4 { wing / 2.0 - 0.7 } else { rc };
        self.flat("Paving", &[-x, -y, x, y], 0.10, true);
        self.band("Paving", &rect(-x, -y, x, y), 0.0, 0.10);
        for e in edges(&off(&l0, rc)) {
            let (a, d, l) = (e.a, e.d, e.l);
            let go = |u: f64| [a[0] + d[0] * u, a[1] + d[1] * u];
            let b = go(l);
            self.m.quad_uv("Lobby", at(a, 0.1), at(b, 0.1), at(b, zl), at(a, zl), [[0.0, 0.0], [l, 0.0], [l, zl], [0.0, zl]], [l, self.h]);
            let k = round_even(l / 2.6).max(1.0);
            for q in 0..=k as i32 { self.ob("Metal", go(0.05 + (l - 0.1) * q as f64 / k), 0.1, d, 0.12, 0.36, zl - 0.1, "bkt") }
            self.ob("Metal", go(l / 2.0), 3.2, d, l, 0.3, 0.16, "k");
        }
        for r in region(&plan, &[NONE]) { self.flat("Soffit", &r, zl, false) }
        // the two entrances, in the recesses on the south and on the east
        let (g0, g1, g2) = (plan[0], plan[1], plan[2]);
        let (rs, re) = (g0[1] + rc, g0[2] - rc);
        let (xs, ys) = ((g1[2] + g0[2]) / 2.0, (g0[1] + g2[1]) / 2.0);
        let aw = 2.7f64.min((g0[2] - g1[2]) / 2.0 - 0.5);
        let ah = 3.1f64.min((g2[1] - g0[1]) / 2.0 - 0.8);
        let pt = [self.portal([xs, rs], [0.0, -1.0], rs + y - 0.1, aw, zl - 2.2), self.portal([re, ys], [1.0, 0.0], x - re - 0.1, ah, zl - 2.2)];
        let cr = if self.slim { 0.36 } else { 0.46 };
        let (n, cr) = self.m.pick((10, cr), (6, cr * 1.06), (4, cr * 1.2)); // (fewer sides, as broad)
        for e in edges(&off(&l0, 0.75)) {
            let k = round_even(e.l / 5.2).max(1.0);
            for q in 0..k as i32 {
                let p = [e.a[0] + e.d[0] * e.l * q as f64 / k, e.a[1] + e.d[1] * e.l * q as f64 / k];
                if pt.iter().any(|t| (p[0] - t[0]).abs() < t[2] && (p[1] - t[1]).abs() < t[3]) { continue }
                self.m.prism("Slab", &ngon(p[0], p[1], cr, n, 0.0), 0.1, zl, None, None);
            }
        }
        vec![[xs, rs], [re, ys]]
    }
    /// A white shell that flares from the doors at c out to the pavement and folds back over itself; o = outward, dep = how
    /// far it comes, a1 h1 = half its width and its height at the pavement. Returns the room it takes: middle, half sizes.
    fn portal(&mut self, c: V2, o: V2, dep: f64, a1: f64, h1: f64) -> [f64; 4] {
        let (d, a0, h0) = ([-o[1], o[0]], a1 * 0.62, 4.6);
        let (n, kk) = self.m.pick((16, 6), (10, 3), (6, 1));
        let ring = |t: f64, a: f64, h: f64| -> Vec<V3> { (0..=n).map(|i| {
            let th = PI * i as f64 / n as f64;
            let cx = th.cos().abs().powf(0.8).copysign(th.cos());
            [c[0] + d[0] * a * cx + o[0] * t, c[1] + d[1] * a * cx + o[1] * t, 0.1 + h * th.sin().max(0.0).powf(0.8)]
        }).collect() };
        let mut all: Vec<Vec<V3>> = (0..=kk).map(|k| { let t = k as f64 / kk as f64; ring(dep * t, a0 + (a1 - a0) * t.powf(2.2), h0 + (h1 - h0) * t.powf(2.2)) }).collect();
        all.push(ring(dep + 0.12, a1 + 0.22, h1 + 0.22));
        all.extend((0..=kk).map(|k| { let t = 1.0 - k as f64 / kk as f64; ring(dep * t, a1 + 0.4 - (a1 - a0 - 0.35) * (1.0 - t.powf(1.6)), h1 + 0.42 - (h1 - h0 - 0.45) * (1.0 - t.powf(1.6))) }));
        for (q, w) in all.windows(2).enumerate() { for i in 0..n {
            let s = [w[0][i], w[0][i + 1], w[1][i + 1], w[1][i]];
            let mid = mul(add(add(s[0], s[1]), add(s[2], s[3])), 0.25);
            let u = (mid[0] - c[0]) * o[0] + (mid[1] - c[1]) * o[1];
            let rad = sub(mid, [c[0] + o[0] * u, c[1] + o[1] * u, 1.0]);
            let hint = if q < kk { mul(rad, -1.0) } else if q == kk { [o[0], o[1], 0.3] } else if q == kk + 1 { add(norm(rad), mul(v3(o), 0.5)) } else { rad };
            // wound to face the hint
            let mut nn = cross(sub(s[1], s[0]), sub(s[2], s[1]));
            if dot(nn, nn) < 1e-10 { nn = cross(sub(s[2], s[1]), sub(s[3], s[2])) }
            if dot(nn, hint) < 0.0 { self.m.quad("Shell", s[3], s[2], s[1], s[0]) } else { self.m.quad("Shell", s[0], s[1], s[2], s[3]) }
        } }
        let mut e = ring(0.06, a0, h0);
        if dot(cross(sub(e[1], e[0]), sub(e[2], e[1])), v3(o)) <= 0.0 { e.reverse() }
        self.m.poly("Lobby", &e);
        let go = |u: f64, t: f64| [c[0] + d[0] * u + o[0] * t, c[1] + d[1] * u + o[1] * t];
        for u in [-a0 * 0.5, 0.0, a0 * 0.5] { self.ob("Metal", go(u, 0.12), 0.1, d, 0.09, 0.12, h0 * if u == 0.0 { 0.97 } else { 0.86 }, "b") }
        self.ob("Metal", go(0.0, 0.12), 2.6, d, 2.0 * a0 * 0.92, 0.12, 0.12, "");
        let (m, side) = (go(0.0, dep / 2.0), a1 + 0.9);
        if o[0].abs() > 0.5 { [m[0], m[1], dep, side] } else { [m[0], m[1], side, dep] }
    }
    // ------------------------------------------------------------------ crown: the last house is an open white frame
    fn crown(&mut self) {
        let plan = self.g[self.g.len() - 1].plan.clone();
        let (r, z, ch, t) = (plan[0], self.h, FL * 1.35, 0.62);
        self.flat("Paving", &r, z, true);
        let (x0, y0, x1, y1) = (r[0] + self.mx * 0.5, r[1] + self.my, r[2], r[3] - self.my * 0.5);
        let zb = z + ch - 0.55;
        self.m.bx("Slab", x0, y0, zb, x1, y0 + t, z + ch, "");
        self.m.bx("Slab", x0, y1 - t, zb, x1, y1, z + ch, "");
        self.m.bx("Slab", x0, y0 + t, zb, x0 + t, y1 - t, z + ch, "fk");
        self.m.bx("Slab", x1 - t, y0 + t, zb, x1, y1 - t, z + ch, "fk");
        for (x, y) in [(x0, y0), (x1 - t, y0), (x1 - t, y1 - t), (x0, y1 - t)] { self.m.bx("Slab", x, y, z, x + t, y + t, zb, "bt") }
        // south part: open terrace under slats; north part: screened plant
        let ps = y0 + (y1 - y0) * 0.45;
        let k = round_even((ps - y0 - t) / 0.8).max(3.0);
        for i in 1..k as i32 { let y = y0 + t + (ps - y0 - t) * i as f64 / k; self.m.bx("Slab", x0 + t, y - 0.11, z + ch - 0.42, x1 - t, y + 0.11, z + ch - 0.1, "lr") }
        if self.m.l == 2 { self.flat("SlatF", &[x0 + t, y0 + t, x1 - t, ps], z + ch - 0.1, true) }
        let (p0, p1, p2, p3, ph) = (x0 + t + 0.25, ps, x1 - t - 0.25, y1 - t - 0.25, ch - 0.9);
        let ring = rect(p0, p1, p2, p3);
        self.band("Louvre", &ring, z, z + ph);
        for q in 0..if self.m.mid() { 6 } else { 0 } {
            let zz = z + 0.3 + q as f64 * (ph - 0.5) / 5.0;
            for e in edges(&ring) {
                let (a, b) = (e.a, [e.a[0] + e.d[0] * e.l, e.a[1] + e.d[1] * e.l]);
                self.m.quad("Metal", [a[0] + e.o[0] * 0.14, a[1] + e.o[1] * 0.14, zz - 0.14], [b[0] + e.o[0] * 0.14, b[1] + e.o[1] * 0.14, zz - 0.14], at(b, zz + 0.14), at(a, zz + 0.14));
            }
        }
        let k = round_even((p3 - p1) / 0.55).max(4.0);
        self.flat("Louvre", &[p0, p1, p2, p3], z + ph - 0.25, true);
        for i in 0..=k as i32 { let y = p1 + (p3 - p1) * i as f64 / k; self.m.bx("Metal", p0, y - 0.07, z + ph - 0.25, p2, y + 0.07, z + ph, "b") }
        self.deck([x0 + t + 0.2, y0 + t, x1 - t - 0.2, ps - 0.3], true, z);
        let l = off(&rect(r[0], r[1], r[2], r[3]), 0.16);
        for i in 0..4 { self.rail(l[i], l[(i + 1) % 4], z) }
        let w = r[2] - r[0] - 1.4;
        let k = round_even(w / 0.85).max(3.0);
        self.planter([r[0] + 0.7, r[1] + 0.4, r[2] - 0.7, r[1] + 1.2], z, 0.5, z + 1.2);
        for i in 0..k as i32 {
            let h = self.rnd.uniform(0.7, 1.2);
            self.blob(r[0] + 0.7 + w * (i as f64 + 0.5) / k, r[1] + 0.8, z + 0.4, 0.5, h, if i % 3 != 0 { "Leaf" } else { "Leaf2" }, 5, false);
        }
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, n) = (lot.w, lot.d, lot.floors as i32);
    let (nx, ny) = (round_even(w / 2.93).max(4.0), round_even(d / 2.95).max(4.0));
    let mut t = T {
        m, rnd: Rand::new((w * 10.0 + d * 100.0 + n as f64) as i64), h: n as f64 * FL, x: w / 2.0, y: d / 2.0,
        nx: nx as i32, ny: ny as i32, mx: w / nx, my: d / ny, slim: w < 15.0, lean: (w + d) * n as f64 > 4600.0, huge: (w + d) * n as f64 > 7000.0, g: vec![], low: 0, top: 0,
    };
    t.stack(n);
    t.houses();
    t.balconies();
    let doors = t.street();
    t.crown();
    let area = t.g.iter().map(|h| (h.f1 - h.f0) as f64 * area(&h.plan)).sum();
    Info { area, pave: 0.10, doors, ..Default::default() }
}
