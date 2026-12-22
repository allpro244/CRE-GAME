//! ROD SCREENS, after The New York Times Building (Renzo Piano, 2007): four pale screens of round rods float off a dark
//! glass body whose corners are cut out; a free white column stands in every cut corner.
//! SHAPE 1 slipped screens, 2 stepping screens, 3 a tower that fills its base but for a terrace. STREET 1 lobby, 2 shops, 3 birch court.
//! ONE GRID: bays of about 3.1 m, floors of 3.55 m, rods on quarter floors. Cut corners are one bay square, steps are
//! whole bays, slots start on a floor and end on a half floor.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
const QF: f64 = FL / 4.0;
/// rods lie on eighths of a floor
const EF: f64 = FL / 8.0;
/// the glass stands this far inside the lot line
const IN: f64 = 0.75;
/// open ground floors
const G: i64 = 2;
/// terraces and slot floors run this far past the glass line
const VE: f64 = 0.35;
/// screens run this far past their last bay line, over the cut corner
const OV: f64 = 0.6;
const RR: f64 = 0.14;
const UP: V3 = [0.0, 0.0, 1.0];

fn rnd(x: f64) -> i64 { round_even(x) as i64 }
fn ord(a: f64, b: f64) -> (f64, f64) { if a <= b { (a, b) } else { (b, a) } }

/// One front: u runs left to right seen from outside, v outwards from the glass.
#[derive(Clone, Copy)]
struct Front { k: char, u: V2, o: V2, p0: V2, l: f64, n: i64, b: f64, i0: i64, i1: i64, j0: i64, j1: i64 }
impl Front {
    fn wall(a: V2, b: V2, bay: f64) -> Front {
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        let u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        let n = rnd(l / bay).max(1);
        Front { k: ' ', u, o: [u[1], -u[0]], p0: a, l, n, b: l / n as f64, i0: 0, i1: 0, j0: 0, j1: 0 }
    }
    fn p(&self, u: f64, v: f64) -> V2 { [self.p0[0] + self.u[0] * u + self.o[0] * v, self.p0[1] + self.u[1] * u + self.o[1] * v] }
    fn p3(&self, u: f64, v: f64, z: f64) -> V3 { at(self.p(u, v), z) }
}
/// A part of the body: bays i0..i1 by j0..j1, floors fa..fb, open floors at `slots`. `turn`: they go
/// round the tower, one on the south and north, the next on the east and west; else each runs round all four fronts.
#[derive(Clone)]
struct Tier { i0: i64, i1: i64, j0: i64, j1: i64, fa: i64, fb: i64, slots: Vec<i64>, turn: bool }
impl Tier {
    /// how many floors high it is, when the next one, or the top, is at b
    fn high(&self, a: i64, b: i64) -> i64 { if a > self.fa && b - a >= if self.turn { 3 } else { 5 } { 2 } else { 1 } }
    /// is the open floor at `a` cut into front k?
    fn cut(&self, k: char, a: i64) -> bool { self.slots.iter().position(|q| *q == a).is_some_and(|i| !self.turn || (i % 2 == 1) == "EW".contains(k)) }
}

struct S<'a> { m: &'a mut Mesh, r: Rand, top: f64, bx: f64, by: f64, x0: f64, y0: f64, nx: i64, ny: i64, floors: i64, sh: u8, gr: u8, ways: usize, info: Info }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, f) = (lot.w, lot.d, lot.floors as i64);
    for n in ["Green", "Leaf"] { m.soft.push(n.into()) }
    let nx = rnd((w - 2.0 * IN) / 3.1).max(5);
    let ny = rnd((d - 2.0 * IN) / 3.1).max(5);
    let mut s = S { m, r: Rand::new(7), top: f as f64 * FL, bx: (w - 2.0 * IN) / nx as f64, by: (d - 2.0 * IN) / ny as f64, x0: -w / 2.0 + IN, y0: -d / 2.0 + IN, nx, ny, floors: f, sh: lot.shape, gr: lot.ground, ways: 0, info: Info::default() };
    let tiers = s.shape();
    for i in 0..tiers.len() { s.tier(&tiers, i) }
    s.roof(&tiers);
    for q in tiers.windows(2) { s.terrace(&q[0], &q[1]) }
    s.ground(&tiers[0], w, d);
    s.info
}

/// Plan of a body with its four corners cut out; g pulls single fronts (W, S, E, N) in and leaves the cuts where they are.
fn cross_(q: [f64; 4], cx: f64, cy: f64, g: [f64; 4]) -> Vec<V2> {
    let [x0, y0, x1, y1] = q;
    let (a, b, c, d) = (x0 + g[0], y0 + g[1], x1 - g[2], y1 - g[3]);
    let (l, r, s, t) = (x0 + cx, x1 - cx, y0 + cy, y1 - cy);
    vec![[l, b], [r, b], [r, s], [c, s], [c, t], [r, t], [r, d], [l, d], [l, t], [a, t], [a, s], [l, s]]
}
/// The fronts on which two tiers stand flush.
fn flush(t: &Tier, b: Option<&Tier>) -> String {
    let Some(b) = b else { return String::new() };
    [('W', t.i0 == b.i0), ('E', t.i1 == b.i1), ('S', t.j0 == b.j0), ('N', t.j1 == b.j1)].iter().filter(|q| q.1).map(|q| q.0).collect()
}
/// The bays of front s that the tier above stands on.
fn cover(s: &Front, up: &Tier, shrink: i64) -> (i64, i64) {
    let (r, o) = match s.k {
        'S' => ((up.i0, up.i1), s.i0),
        'E' => ((up.j0, up.j1), s.j0),
        'N' => ((s.i1 - up.i1, s.i1 - up.i0), 0),
        _ => ((s.j1 - up.j1, s.j1 - up.j0), 0),
    };
    (r.0 - o + shrink, r.1 - o - shrink)
}

impl S<'_> {
    fn x(&self, i: i64) -> f64 { self.x0 + self.bx * i as f64 }
    fn y(&self, j: i64) -> f64 { self.y0 + self.by * j as f64 }

    /// a very big building: what nobody can see from the street or the air is drawn more simply
    fn big(&self) -> bool { (self.nx + self.ny) * self.floors > 900 }
    /// a slim tower, where thin parts at the edges are a good share of the outline
    fn slim(&self) -> bool { (self.bx * self.nx as f64).min(self.by * self.ny as f64) < 18.0 }
    /// a post of a screen: on a slim tower it stays at every level, though it is thin
    #[allow(clippy::too_many_arguments)]
    fn post(&mut self, s: &Front, mat: &str, u: f64, v: f64, z0: f64, z1: f64) {
        let l = self.m.l;
        if self.slim() { self.m.l = 0 }
        self.b(s, mat, u - 0.08, u + 0.08, v - 0.36, v - 0.17, z0, z1, "b");
        self.m.l = l;
    }

    // ------------------------------------------------------------------ the shape
    fn shape(&self) -> Vec<Tier> {
        let mut l = self.steps();
        // a stepping tower's own shafts get an open floor too, once they are very tall
        if self.sh == 2 { for t in l.iter_mut().filter(|t| t.fb - t.fa >= 26) { t.slots = vec![t.fa + rnd((t.fb - t.fa) as f64 * 0.55)] } }
        l
    }
    fn steps(&self) -> Vec<Tier> {
        let (nx, ny, f) = (self.nx, self.ny, self.floors);
        let l = f - G;
        let lf = l as f64;
        let t = |i0, i1, j0, j1, fa, fb, slots: Vec<i64>, turn| Tier { i0, i1, j0, j1, fa, fb, slots, turn };
        match self.sh {
            1 => {
                // gardens that climb round the tower: south, east, south ..; each screen between them has its own height
                let q: &[f64] = if l >= 56 { &[0.14, 0.30, 0.46, 0.62, 0.78] } else if l >= 20 { &[0.22, 0.44, 0.70] } else if l >= 11 { &[0.32, 0.62] } else if l >= 8 { &[0.45] } else { &[] };
                vec![t(0, nx, 0, ny, G, f, q.iter().map(|q| G + rnd(lf * q)).collect(), true)]
            }
            2 => {
                let s1 = rnd(ny as f64 * 0.2).max(1);
                let s2 = if ny < 12 { 1 } else { 2 };
                if l >= 9 && nx >= 6 && ny >= 6 {
                    let a = G + rnd(lf * 0.29);
                    let b = a + rnd(lf * 0.33);
                    vec![t(0, nx, 0, ny, G, a, vec![], false), t(0, nx - 1, s1, ny, a, b, vec![], false), t(0, (nx - 2).max(4), (s1 + s2).min(ny - 3), ny, b, f, vec![], false)]
                } else {
                    let a = G + (l / 2).max(1);
                    vec![t(0, nx, 0, ny, G, a, vec![], false), t(0, nx - 1, s1, ny, a, f, vec![], false)]
                }
            }
            _ => {
                let p = if f >= 60 { 10 } else if f >= 40 { 8 } else if f >= 22 { 6 } else if f >= 15 { 5 } else { 3 };
                let wide = self.bx * nx as f64 + 2.0 * IN > (self.by * ny as f64 + 2.0 * IN) * 1.15;
                let n = if wide { nx } else { ny };
                // (the terrace takes a sixth of the length: any more and it reads as a tower beside a hall)
                let s1 = (n - 4).min(rnd(n as f64 * 0.16)).max(1);
                let h = (f - p) as f64;
                let cut = if h >= 36.0 { vec![p + rnd(h * 0.42), p + rnd(h * 0.76)] } else if h >= 13.0 { vec![p + rnd(h * 0.68)] } else { vec![] };
                vec![t(0, nx, 0, ny, G, p, vec![], false), if wide { t(0, nx - s1, 1, ny, p, f, cut, false) } else { t(0, nx - 1, s1, ny, p, f, cut, false) }]
            }
        }
    }
    fn sideset(&self, t: &Tier) -> [Front; 4] {
        let (x0, x1, y0, y1) = (self.x(t.i0), self.x(t.i1), self.y(t.j0), self.y(t.j1));
        let (nx, ny) = (t.i1 - t.i0, t.j1 - t.j0);
        let f = |k, u, o, p0, l: f64, n: i64| Front { k, u, o, p0, l, n, b: l / n as f64, i0: t.i0, i1: t.i1, j0: t.j0, j1: t.j1 };
        [f('S', [1.0, 0.0], [0.0, -1.0], [x0, y0], x1 - x0, nx), f('E', [0.0, 1.0], [1.0, 0.0], [x1, y0], y1 - y0, ny), f('N', [-1.0, 0.0], [0.0, 1.0], [x1, y1], x1 - x0, nx), f('W', [0.0, -1.0], [-1.0, 0.0], [x0, y1], y1 - y0, ny)]
    }

    // ------------------------------------------------------------------ small tools
    #[allow(clippy::too_many_arguments)]
    fn b(&mut self, s: &Front, mat: &str, u0: f64, u1: f64, v0: f64, v1: f64, z0: f64, z1: f64, skip: &str) {
        let c = s.p((u0 + u1) / 2.0, (v0 + v1) / 2.0);
        self.m.obox(mat, at(c, z0), at(s.u, 0.0), [-s.o[0], -s.o[1], 0.0], UP, u1 - u0, v1 - v0, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn bar(&mut self, mat: &str, p: V3, q: V3, w: f64, d: f64, out: V3, skip: &str) {
        let t = norm(sub(q, p));
        let out = if dot(out, t).abs() > 0.95 { UP } else { out };
        let o = norm(sub(out, mul(t, dot(out, t))));
        let v = sub(q, p);
        self.m.obox(mat, p, cross(t, o), mul(o, -1.0), t, w, d, dot(v, v).sqrt(), skip)
    }
    /// a flat strip from p to q that looks along `out`: what is left of a thin bar at the middle level
    fn strip(&mut self, mat: &str, p: V3, q: V3, w: f64, out: V3) {
        let r = mul(norm(cross(norm(sub(q, p)), norm(out))), w / 2.0);
        self.m.quad(mat, sub(p, r), add(p, r), add(q, r), sub(q, r));
    }
    /// the same between two points (u, v, z) of a front
    fn sbar(&mut self, s: &Front, mat: &str, a: V3, b: V3, w: f64, d: f64, skip: &str) { self.bar(mat, s.p3(a[0], a[1], a[2]), s.p3(b[0], b[1], b[2]), w, d, at(s.o, 0.0), skip) }
    #[allow(clippy::too_many_arguments)]
    fn flat(&mut self, s: &Front, mat: &str, u0: f64, u1: f64, v0: f64, v1: f64, z: f64, down: bool) {
        let mut p = [s.p3(u0, v1, z), s.p3(u1, v1, z), s.p3(u1, v0, z), s.p3(u0, v0, z)];
        if down { p.reverse() }
        let uv = p.map(|p| [p[0], p[1]]);
        self.m.poly_uv(mat, &p, &uv, [0.0; 2])
    }
    #[allow(clippy::too_many_arguments)]
    fn wall(&mut self, s: &Front, mat: &str, u0: f64, u1: f64, v: f64, z0: f64, z1: f64) { self.glass(mat, s.p(u0, v), s.p(u1, v), z0, z1, 0.0) }
    fn glass(&mut self, mat: &str, a: V2, b: V2, z0: f64, z1: f64, inset: f64) { self.m.glass(mat, a, b, z0, z1, self.top, inset, 0.0, None) }
    fn floor(&mut self, mat: &str, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        self.m.quad_uv(mat, [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], [0.0; 2])
    }
    /// One rod. kind 0: two faces, for the floors above (it stands before the glass, nobody sees its back); 1: four sided
    /// all round, against the sky; 3: three faces, for the floors between; 2: eight sided with ends, for the street. Afar two or three flat faces.
    #[allow(clippy::too_many_arguments)]
    fn rod(&mut self, s: &Front, mat: &str, u0: f64, u1: f64, v: f64, z: f64, r: f64, kind: u8) {
        let deg: &[f64] = match (kind, self.m.l) {
            (1, 0 | 1) => &[-90.0, 0.0, 90.0, 180.0, 270.0],
            (1, _) => &[-90.0, 30.0, 150.0, 270.0],
            (2, 0) => &[-112.5, -67.5, -22.5, 22.5, 67.5, 112.5, 157.5],
            (3, 0) => &[-90.0, -30.0, 30.0, 90.0],
            (_, 0 | 1) => &[-90.0, 5.0, 100.0],
            _ if self.slim() => &[-60.0, 105.0, -60.0], // (a slim tower shows the backs of the far screens)
            _ => &[-60.0, 105.0],
        };
        let ring = |u: f64| -> Vec<V3> { deg.iter().map(|t| { let t = t.to_radians(); s.p3(u, v + t.cos() * r, z + t.sin() * r) }).collect() };
        let (p, mut q) = (ring(u0), ring(u1));
        for i in 0..deg.len() - 1 { self.m.quad(mat, p[i + 1], p[i], q[i], q[i + 1]) }
        if kind == 2 && self.m.near() { self.m.poly(mat, &p); q.reverse(); self.m.poly(mat, &q) }
    }
    /// a band of rods from far away: its sunny upper face and its lower one (a slim tower shows the backs of its far screens too)
    #[allow(clippy::too_many_arguments)]
    fn blade(&mut self, s: &Front, u0: f64, u1: f64, v: f64, z: f64, r: f64, h: f64) {
        let q = |u: f64, dv: f64, dz: f64| s.p3(u, v + dv, z + dz);
        self.m.quad("Rod", q(u0, r, -h), q(u1, r, -h), q(u1, r, h), q(u0, r, h));
        self.m.quad("Rod", q(u0, r, h), q(u1, r, h), q(u1, -r, h), q(u0, -r, h));
        if self.slim() { self.m.quad("Rod", q(u1, -r, -h), q(u0, -r, -h), q(u0, -r, h), q(u1, -r, h)) }
    }
    #[allow(clippy::too_many_arguments)]
    fn blob(&mut self, mat: &str, c: V3, rx: f64, ry: f64, rz: f64, nu: usize, nv: usize, rough: f64) {
        let ph = self.r.random() * 6.0;
        if !self.m.near() {
            // from afar a leafy ball is a double pyramid; the same random numbers are drawn, so nothing else moves
            for _ in 0..nu * (nv - 1) { self.r.random(); }
            let n = self.m.pick(6, 5, 4);
            let q: Vec<V3> = (0..n).map(|j| { let a = 2.0 * PI * j as f64 / n as f64 + ph; [c[0] + rx * a.cos(), c[1] + ry * a.sin(), c[2].max(0.03)] }).collect();
            for j in 0..n {
                let e = (j + 1) % n;
                self.m.poly(mat, &[q[j], q[e], [c[0], c[1], c[2] + rz]]);
                self.m.poly(mat, &[q[e], q[j], [c[0], c[1], (c[2] - rz).max(0.02)]]);
            }
            return;
        }
        let mut p = vec![vec![[0.0; 3]; nu]; nv + 1];
        for i in 0..=nv {
            let f = -PI / 2.0 + PI * i as f64 / nv as f64;
            let inner = i > 0 && i < nv;
            for j in 0..nu {
                let a = 2.0 * PI * j as f64 / nu as f64 + ph;
                let k = if inner { 1.0 + (self.r.random() * 2.0 - 1.0) * rough } else { 1.0 };
                p[i][j] = [c[0] + rx * f.cos() * a.cos() * k, c[1] + ry * f.cos() * a.sin() * k, (c[2] + rz * f.sin() * k).max(0.03)];
            }
        }
        for i in 0..nv {
            for j in 0..nu {
                let j2 = (j + 1) % nu;
                if i == 0 { self.m.poly(mat, &[p[0][0], p[1][j2], p[1][j]]) }
                else if i == nv - 1 { self.m.poly(mat, &[p[i][j], p[i][j2], p[nv][0]]) }
                else { self.m.poly(mat, &[p[i][j], p[i][j2], p[i + 1][j2], p[i + 1][j]]) }
            }
        }
    }
    /// A pale trough with round shrubs that stay inside its rim.
    #[allow(clippy::too_many_arguments)]
    fn planter(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, h: f64, tall: f64) {
        if x1 - x0 < 0.4 || y1 - y0 < 0.4 { return }
        if self.m.l == 2 { self.m.bx("Green", x0 + 0.1, y0 + 0.1, z, x1 - 0.1, y1 - 0.1, z + h + tall * 0.6, "b"); return }
        self.m.bx("Stone", x0, y0, z, x1, y1, z + h, "b");
        self.floor("Green", x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1, z + h + 0.02);
        let (lx, ly) = (x1 - x0, y1 - y0);
        let (w, l) = ord(lx, ly);
        let n = rnd(l / (w * 1.15)).max(1);
        let r = (w / 2.0 - 0.1).min(l / n as f64 * 0.56);
        for i in 0..n {
            let t = (i as f64 + 0.5) / n as f64;
            let c = if lx >= ly { [x0 + lx * t, (y0 + y1) / 2.0] } else { [(x0 + x1) / 2.0, y0 + ly * t] };
            let k = self.r.uniform(0.84, 1.0);
            let g = self.r.uniform(0.8, 1.1);
            self.blob("Green", at(c, z + h + tall * 0.30), r * k, r * k, tall * 0.7 * g, if self.big() { 5 } else { 6 }, if self.big() { 2 } else { 3 }, 0.06);
        }
    }
    /// A small round tree: a trunk and n small clumps of leaf round a dark heart.
    fn tree(&mut self, x: f64, y: f64, z: f64, h: f64, n: usize) {
        let r = h * 0.31;
        let c = z + h - r * 0.98;
        self.m.bx("Birch", x - 0.08, y - 0.08, z, x + 0.08, y + 0.08, c, "bt");
        let k = if n == 0 { 1.12 } else { self.m.pick(0.82, 1.12, 1.2) };
        self.blob("Green", [x, y, c], r * k, r * k, r * k * 0.97, 6, 3, 0.05);
        let g = 1.7 / (n.max(1) as f64).sqrt(); // fewer clumps are larger
        for i in 0..n {
            let q = 1.0 - 2.0 * (i as f64 + 0.5) / n as f64;
            let a = i as f64 * 2.39996 + x;
            let s = (1.0 - q * q).sqrt();
            let k = r * self.r.uniform(0.74, 0.86);
            if !self.m.near() { for _ in 0..6 { self.r.random(); } continue }
            self.blob(if i % 3 != 0 { "Green" } else { "Leaf" }, [x + a.cos() * s * k, y + a.sin() * s * k, c + q * k * 0.95], r * g, r * g, r * g * 0.88, 5, 2, 0.12);
        }
    }
    /// A thin pale trunk that forks, with light tufts of leaf.
    fn birch(&mut self, x: f64, y: f64, z: f64, h: f64, wide: f64) {
        let n = 10;
        let q = |r: f64, dx: f64, dy: f64| -> Vec<V2> { [0.3f64, 1.87, 3.44, 5.01].iter().map(|t| [x + t.cos() * r + dx, y + t.sin() * r + dy]).collect() };
        let (dx, dy) = (self.r.uniform(-0.25, 0.25), self.r.uniform(-0.25, 0.25));
        if self.m.mid() { self.m.loft("Birch", &q(0.12, 0.0, 0.0), &q(0.05, dx, dy), z, z + h * 0.93) }
        for i in 0..2 {
            let t = 0.22 + 0.27 * i as f64;
            self.m.bx("Dark", x - 0.115 + dx * t, y - 0.115 + dy * t, z + h * t, x + 0.115 + dx * t, y + 0.115 + dy * t, z + h * t + 0.10, "");
        }
        for i in 0..n {
            let t = 0.44 + 0.58 * i as f64 / (n as f64 - 1.0);
            let a = i as f64 * 2.4 + x * 3.0;
            let r = (0.78 + 0.22 * (i as f64 * 1.9).sin()) * (1.0 - 0.45 * ((t - 0.44) / 0.58)) * h * 0.115 * wide;
            if self.m.l == 2 || (self.m.l == 1 && i % 2 == 1) { for _ in 0..13 { self.r.random(); } continue }
            let r = if self.m.near() { r } else { r * 1.25 };
            self.blob(if i % 5 == 1 { "Green" } else { "Leaf" }, [x + dx * t + a.cos() * h * 0.075 * wide, y + dy * t + a.sin() * h * 0.075 * wide, z + h * t], r, r, r * 0.8, 6, 3, 0.2);
        }
    }
    /// A glass balustrade: pale panes, a white rail, a post at each end and about every bay.
    fn rail(&mut self, s: &Front, u0: f64, u1: f64, v: f64, z: f64) {
        let n = rnd((u1 - u0) / 3.0).max(1);
        self.wall(s, "Pane", u0, u1, v + 0.02, z + 0.08, z + 1.05);
        let q = [s.p3(u1, v - 0.02, z + 0.08), s.p3(u0, v - 0.02, z + 0.08), s.p3(u0, v - 0.02, z + 1.05), s.p3(u1, v - 0.02, z + 1.05)];
        self.m.poly("Pane", &q);
        self.b(s, "Steel", u0, u1, v - 0.05, v + 0.05, z + 1.05, z + 1.14, "");
        for i in 0..=n { let u = u0 + 0.05 + (u1 - u0 - 0.1) * i as f64 / n as f64; self.b(s, "Steel", u - 0.04, u + 0.04, v - 0.06, v + 0.06, z, z + 1.05, "bt") }
    }

    // ------------------------------------------------------------------ one screen
    /// Rods from quarter floor qa to qb on front s between the cut corners, split at every bay line, then thinning to the
    /// sky for `sky` metres except in the bays that `cov` names.
    #[allow(clippy::too_many_arguments)]
    fn screen(&mut self, s: &Front, v: f64, qa: i64, qb: i64, sky: f64, cov: Option<(i64, i64)>, street: bool) {
        let (a0, b0) = (s.b, s.l - s.b);
        let m = s.n - 2;
        let e = |i: i64| a0 + s.b * i as f64;
        let (panels, ends) = (pairs(m), [0, m]); // a screen is made of panels two bays wide
        let seg = |i: i64| (if i == 0 { a0 - OV } else { e(i) + 0.09 }, if i == m - 1 { b0 + OV } else { e(i + 1) - 0.09 });
        let mut t = 2 * qa;
        while t < 2 * qb {
            if !band(t, 2 * qa, 2 * qb) { t += 1; continue }
            let z = t as f64 * EF + 0.15;
            if self.m.l == 2 { // a whole band is one fat blade, as high as its rods together
                let mut n = 1;
                while n < 8 && t + n < 2 * qb && band(t + n, 2 * qa, 2 * qb) { n += 1 }
                self.blade(s, a0 - OV, b0 + OV, v, z + (n - 1) as f64 * EF / 2.0, RR, n as f64 * 0.175);
                t += n;
                continue;
            }
            if !self.m.near() { self.rod(s, "Rod", a0 - OV, b0 + OV, v, z, RR, 0) }
            else {
                // joints at the floors one sees from the street; higher up a rod runs from end to end
                let low = t < 8 * (G + if self.big() { 2 } else { 4 });
                let k = if t < 8 * (G + 1) && street { 2 } else if low { 3 } else { 0 };
                for w in (if low { &panels[..] } else { &ends[..] }).windows(2) { self.rod(s, "Rod", if w[0] == 0 { a0 - OV } else { e(w[0]) + 0.03 }, if w[1] == m { b0 + OV } else { e(w[1]) - 0.03 }, v, z, RR, k) }
            }
            t += 1;
        }
        let (zb, za) = (qb as f64 * QF, qa as f64 * QF);
        let free: Vec<i64> = (0..m).filter(|i| sky > 0.0 && !cov.is_some_and(|c| c.0 <= i + 1 && i + 1 < c.1)).collect();
        let (f0, f1) = (free.first().copied().unwrap_or(-9), free.last().copied().unwrap_or(-9));
        if !free.is_empty() {
            // the rods go on past the roof, further and further apart, up to one strong rail
            let (mut z, mut p) = (zb + 0.15, EF);
            while z < zb + sky - p * 0.8 { self.rod(s, "Rod", seg(f0).0, seg(f1).1, v, z, RR * 0.9, 1); p *= 1.10; z += p }
            self.b(s, "Rod", seg(f0).0, seg(f1).1, v - 0.18, v + 0.18, zb + sky - 0.2, zb + sky + 0.2, "");
        }
        // what carries it: a darker post behind every joint, white above the roof, arms back to the slabs, a white plate at each free end
        for i in 0..=m {
            let u = e(i);
            if self.m.mid() { self.post(s, "Post", u, v, za - 0.05, zb) }
            let mut f = qa / 4 + 1;
            while f < qb / 4 + 1 {
                if (f * 4 <= qa + 16 || !street) && self.m.near() && (f < G + 5 || !self.big()) { let z = f as f64 * FL; self.b(s, "Steel", u - 0.05, u + 0.05, 0.0, v - 0.36, z - 0.10, z + 0.06, if qa < 4 * (G + 6) { "fk" } else { "fkbl" }) }
                f += if street { 2 } else { 3 };
            }
            if !free.is_empty() && ((f0 <= i && i <= f1 + 1 && (i - f0) % 2 == 0) || i == f1 + 1) {
                self.post(s, "Steel", u, v, zb, zb + sky);
                self.sbar(s, "Steel", [u, 0.12, zb + 1.0], [u, v - 0.3, zb + (sky * 0.6).min(FL * 1.2)], 0.1, 0.1, "bt");
            }
        }
        for (u, q, i) in [(a0 - OV, -1.0, 0), (b0 + OV, 1.0, m - 1)] {
            let (a, b) = ord(u + q * 0.01, u + q * 0.31);
            let zt = zb + if free.contains(&i) { sky + 0.2 } else { 0.1 };
            let l = std::mem::replace(&mut self.m.l, 0); // (thin, but the edge of a screen: it stays at every level)
            self.b(s, "Steel", a, b, v - 0.24, v + 0.20, za - 0.08, zt, "");
            self.m.l = l;
        }
        self.b(s, "Post", a0 - OV, b0 + OV, v - 0.12, v + 0.12, za - 0.10, za - 0.02, "");
    }

    // ------------------------------------------------------------------ the body, tier by tier
    fn corner(&self, t: &Tier, sx: f64, sy: f64) -> [f64; 4] {
        let cx = self.x(if sx < 0.0 { t.i0 } else { t.i1 });
        let cy = self.y(if sy < 0.0 { t.j0 } else { t.j1 });
        [cx, cy, cx - sx * self.bx, cy - sy * self.by]
    }
    /// A pale slab that closes a cut corner level with the floor beside it, with a glass rail on its two outer edges.
    #[allow(clippy::too_many_arguments)]
    fn notch(&mut self, t: &Tier, sx: f64, sy: f64, z: f64, rails: bool, floor: bool, h: f64) {
        let [cx, cy, ex, ey] = self.corner(t, sx, sy);
        let (ox, oy) = (cx + sx * VE, cy + sy * VE);
        let ((a, b), (c, d)) = (ord(ox, ex), ord(oy, ey));
        self.m.bx("Steel", a, c, z - h, b, d, z + 0.03, "t");
        if floor { self.floor("Pave", a, c, b, d, z + 0.03) }
        if rails {
            for (p, q, o) in [([ex, oy - sy * 0.08], [ox - sx * 0.03, oy - sy * 0.08], [0.0, sy]), ([ox - sx * 0.08, oy - sy * 0.03], [ox - sx * 0.08, ey], [sx, 0.0])] {
                let mut w = Front::wall(p, q, 3.1);
                if w.o[0] * o[0] + w.o[1] * o[1] < 0.0 { w = Front::wall(q, p, 3.1) }
                self.rail(&w, 0.0, w.l, 0.0, z + 0.03);
            }
        }
    }
    fn tier(&mut self, tiers: &[Tier], ti: usize) {
        let t = &tiers[ti];
        let up = tiers.get(ti + 1);
        let (fl, nf) = (self.floors, |k: i64| k as f64 * FL);
        let sides = self.sideset(t);
        let (lowf, upf) = (flush(t, if ti > 0 { Some(&tiers[ti - 1]) } else { None }), flush(t, up));
        let (has_low, has_up) = (ti > 0, up.is_some());
        let k_ = if fl >= 16 { 1.0 } else if fl >= 9 { 0.75 } else { 0.5 };
        // how far each screen runs past this roof
        let sky_ = |k: char| -> f64 {
            (if !has_up { (match k { 'S' => 1.3, 'E' => 2.4, 'W' => 3.0, _ => 3.8 }) * k_ } else { (if self.sh == 2 { 1.0 } else { 0.8 }) * if fl >= 12 { 1.0 } else { 0.6 } }) * FL
        };
        let sky = [sky_('S'), sky_('E'), sky_('N'), sky_('W')];
        let skyof = |k: char| sky["SENW".find(k).unwrap()];
        let rec = 2f64.min(self.bx - 0.5).min(self.by - 0.5);
        let mut cs = vec![t.fa];
        cs.extend(&t.slots);
        cs.push(t.fb);
        self.info.area += ((t.i1 - t.i0) * (t.j1 - t.j0) - 4) as f64 * self.bx * self.by * nf(t.fb - t.fa) / FL;
        let off = |k: char, a: i64| (0.90 - 0.12 * (ti as f64 + t.slots.iter().filter(|c| **c <= a && t.cut(k, **c)).count() as f64)).max(0.66);
        let q4 = [self.x(t.i0), self.y(t.j0), self.x(t.i1), self.y(t.j1)];
        for ab in cs.windows(2) {
            let (a, b) = (ab[0], ab[1]);
            let brk: Vec<char> = "SENW".chars().filter(|k| a > G && ((a == t.fa && has_low && lowf.contains(*k)) || t.cut(*k, a))).collect();
            // a garden is two floors high where there is room
            let hs = t.high(a, b);
            let mut q = a;
            if a > G {
                // the glass, drawn in where a slot has its terrace
                q = a + hs;
                let g = ['W', 'S', 'E', 'N'].map(|k| if brk.contains(&k) { rec } else { 0.0 });
                let r = cross_(q4, self.bx, self.by, g);
                for w in 0..12 { self.glass("Glass", r[w], r[(w + 1) % 12], nf(a), nf(q), 0.0) }
            }
            let r = cross_(q4, self.bx, self.by, [0.0; 4]);
            for w in 0..12 { self.glass("Glass", r[w], r[(w + 1) % 12], nf(q), nf(b), 0.0) }
            for s in &sides {
                let (u0, u1) = (s.b, s.l - s.b);
                if a > G && (a == t.fa || t.cut(s.k, a)) {
                    // a real open floor: paving, balustrade, a planter in every bay, light under the ceiling
                    let g = if brk.contains(&s.k) { rec } else { 0.0 };
                    let (z, zq) = (nf(a), nf(q));
                    if g > 0.0 {
                        self.info.area -= g * (u1 - u0);
                        self.flat(s, "Pave", u0, u1, -g - 0.05, VE, z + 0.05, false);
                        self.b(s, "Steel", u0, u1, -0.1, VE, z - 0.42, z + 0.05, "tk");
                        self.flat(s, "Warm", u0, u1, -g - 0.02, 0.0, zq - 0.02, true);
                        self.rail(s, u0, u1, VE - 0.08, z + 0.05);
                        // the warm wall behind the garden, a glass door in every bay
                        for i in 0..s.n - 1 {
                            let u = u0 + s.b * i as f64;
                            let (p, r) = ((u - s.b * 0.24).max(u0), (u + s.b * 0.24).min(u1));
                            if self.m.l == 2 { self.wall(s, "Warm", p, r, 0.22 - g, z + 0.05, zq - 0.1) } else { self.b(s, "Warm", p, r, -g, 0.22 - g, z + 0.05, zq - 0.1, "bk") }
                        }
                        self.b(s, "Warm", u0, u1, -g, -g + 0.2, zq - 1.0, zq - 0.1, "blrk");
                        if self.m.l == 2 { let (c, d) = (s.p(u0 + 0.4, VE - 1.25), s.p(u1 - 0.4, VE - 0.25)); self.planter(c[0].min(d[0]), c[1].min(d[1]), c[0].max(d[0]), c[1].max(d[1]), z + 0.05, 0.42, 1.2) }
                        for i in 0..s.n - 2 {
                            if self.m.l == 2 { break }
                            let u = u0 + s.b * i as f64;
                            let (c, d) = (s.p(u + 0.4, VE - 1.25), s.p(u + s.b - 0.4, VE - 0.25));
                            self.planter(c[0].min(d[0]), c[1].min(d[1]), c[0].max(d[0]), c[1].max(d[1]), z + 0.05, 0.42, 0.6);
                            if i % 2 == 0 { let c = s.p(u + s.b / 2.0, VE - 0.8); self.tree(c[0], c[1], z + 0.42, 1.0 + 1.7 * hs as f64, if self.big() { 0 } else { 7 }) }
                        }
                    }
                    self.b(s, "Light", u0 + 0.1, u1 - 0.1, -g + 0.02, -g + 0.30, zq - 0.42, zq - 0.14, "k");
                    self.b(s, "Steel", u0, u1, -0.05, 0.16, zq - 0.10, zq + 0.24, "k");
                    for i in 1..(s.n - 2) * 2 { let u = u0 + s.b * i as f64 / 2.0; self.b(s, "Steel", u - 0.05, u + 0.05, -g, -g + 0.09, z + 0.05, zq - 0.12, "btk") }
                    for i in 0..s.n - 1 {
                        let u = u0 + s.b * i as f64;
                        self.b(s, "Steel", u - 0.07, u + 0.07, off(s.k, a) - 0.36, off(s.k, a) - 0.17, if g > 0.0 { z - 0.1 } else { z + 1.1 }, if b - a > 2 { ((a + hs) as f64 + 0.5) * FL } else { zq }, "bt");
                    }
                }
            }
            // the cut corners: a free white column, beams and thin cross rods
            for (sx, sy) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
                let [cx, cy, ex, ey] = self.corner(t, sx, sy);
                let (kx, ky) = (if sx < 0.0 { 'W' } else { 'E' }, if sy < 0.0 { 'S' } else { 'N' });
                let (px, py) = (cx - sx * 0.3, cy - sy * 0.3);
                let (z0, z1) = (nf(a), nf(b));
                let m = rnd((b - a) as f64 / 3.0).max(1);
                let st = (b - a) as f64 / m as f64;
                let stays = b < t.fb || (has_up && upf.contains(kx) && upf.contains(ky));
                let c = 0.30;
                // above the last roof it goes on to the top of the lower screen beside it, tied to both
                let hi = if stays { z1 } else if has_up { z1 + 1.3 } else { z1 + skyof(kx).min(skyof(ky)) + 0.2 };
                self.m.bx("Steel", px - c, py - c, if a > G { z0 } else { 0.5 }, px + c, py + c, hi, "b");
                if !stays && !has_up {
                    let (vx, vy) = (cx + sx * (off(kx, t.fb) - 0.3), cy + sy * (off(ky, t.fb) - 0.3));
                    for z in [hi - 0.45, z1 + 0.62 * (hi - z1)] {
                        let h = if z > hi - 0.5 { 0.4 } else { 0.24 };
                        if z < z1 + 1.6 { continue }
                        self.m.bx("Steel", px.min(ex), py - 0.12, z, px.max(ex), py + 0.12, z + h, "");
                        self.m.bx("Steel", px - 0.12, py.min(ey), z, px + 0.12, py.max(ey), z + h, "");
                        self.m.bx("Steel", ex - 0.12, py.min(vy), z + 0.01, ex + 0.12, py.max(vy), z + h - 0.01, "");
                        self.m.bx("Steel", px.min(vx), ey - 0.12, z + 0.01, px.max(vx), ey + 0.12, z + h - 0.01, "");
                    }
                }
                if a > G && a > t.fa { self.notch(t, sx, sy, z0, true, true, 0.42) }
                let low = lowf.contains(kx) && lowf.contains(ky);
                for i in 0..=m {
                    let f = b.min(a + rnd(i as f64 * st));
                    let z = nf(f) - 0.32;
                    if i > 0 || a == G || (a == t.fa && !low) {
                        self.m.bx("Steel", px.min(ex), py - 0.09, z, px.max(ex), py + 0.09, z + 0.3, "lr");
                        self.m.bx("Steel", px - 0.09, py.min(ey), z, px + 0.09, py.max(ey), z + 0.3, "fk");
                    }
                    if i < m {
                        let z2 = nf(b.min(a + rnd((i + 1) as f64 * st))) - 0.32;
                        for (bb, o) in [([ex, py], [0.0, sy, 0.0]), ([px, ey], [sx, 0.0, 0.0])] {
                            { let (za, zb, e) = if i % 2 == 0 { (z + 0.34, z2, 0.0) } else { (z2, z + 0.34, 0.0) };
                                let (p, q) = ([px + o[0] * e, py + o[1] * e, za], [bb[0] + o[0] * e, bb[1] + o[1] * e, zb]);
                                self.bar("Steel", p, q, 0.2, 0.14, o, "bt");
                                if self.m.l == 1 || (self.m.l == 2 && fl <= 12) { self.strip("Steel", p, q, 0.2, o); self.strip("Steel", q, p, 0.2, mul(o, -1.0)) }
                                else if self.m.l == 2 && self.slim() { self.strip("Steel", p, q, 0.2, o) }
                            }
                        }
                    }
                }
            }
        }
        // ---- the screens
        for (si, s) in sides.iter().enumerate() {
            let c2: Vec<i64> = cs.iter().copied().filter(|a| *a == t.fa || *a == t.fb || t.cut(s.k, *a)).collect();
            for ab in c2.windows(2) {
                let (a, b) = (ab[0], ab[1]);
                // (as the open floor below it: two floors and a half, or one and a half)
                let to = cs.iter().copied().find(|c| *c > a).unwrap_or(b);
                let n = b - a;
                let qa = if a == G { 4 * a } else if t.high(a, to) == 2 { 4 * a + 10 } else { 4 * a + if n > 2 { 6 } else if n == 2 { 4 } else { 2 } };
                let last = b == t.fb;
                let cv = up.filter(|_| last && upf.contains(s.k)).map(|u| cover(s, u, 0));
                self.screen(s, off(s.k, a), qa, 4 * b, if last { sky[si] } else { 0.0 }, cv, a == G);
            }
        }
        // ---- the roof of the tier: paved to the edge, a parapet on the fronts, glass rails at the corners
        let zr = nf(t.fb);
        self.floor("Pave", q4[0] - VE, q4[1] - VE, q4[2] + VE, q4[3] + VE, zr + 0.025);
        for (sx, sy) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] { self.notch(t, sx, sy, zr, true, false, 0.42) }
        for s in &sides {
            let cv = up.filter(|_| upf.contains(s.k)).map_or((99, 99), |u| cover(s, u, 1));
            let g: Vec<i64> = (1..s.n - 1).filter(|i| !(cv.0 <= *i && *i < cv.1)).collect();
            if let (Some(a), Some(b)) = (g.first(), g.last()) {
                let (u0, u1) = (s.b * *a as f64, s.b * (*b + 1) as f64);
                self.b(s, "Stone", u0, u1, 0.04, VE, zr - 0.42, zr + 0.95, "b");
                self.b(s, "Steel", u0 - 0.02, u1 + 0.02, 0.0, VE + 0.03, zr + 0.95, zr + 1.07, "");
            } else if has_up { self.b(s, "Steel", s.b, s.l - s.b, -0.02, VE - 0.02, zr - 0.42, zr, "tk") }
        }
    }

    // ------------------------------------------------------------------ the roof
    fn roof(&mut self, tiers: &[Tier]) {
        let t = tiers.last().unwrap();
        let zt = self.top + 0.03;
        let (xa, xb, ya, yb) = (self.x(t.i0), self.x(t.i1), self.y(t.j0), self.y(t.j1));
        let l = 17f64.min(xb - xa - 2.0 * self.bx + 0.6);
        let pd = 3f64.min(self.by - 0.1);
        let cx = (xa + xb) / 2.0;
        let big = yb - ya >= 14.5; // a small roof keeps one thing only: the tray
        if big { self.plant(cx - l / 2.0, yb - 0.45 - pd, cx + l / 2.0, yb - 0.45, zt) }
        self.info.trays.push(Tray { x0: xa + 0.7, y0: ya + 0.7, x1: xb - 0.7, y1: if big { yb - 0.45 - pd - 0.5 } else { yb - 0.7 }, z: zt });
        let k_ = if self.floors >= 16 { 1.0 } else if self.floors >= 9 { 0.75 } else { 0.5 };
        if self.sh != 2 && self.floors >= 8 && big { self.mast(cx, yb - 0.45 - pd / 2.0, zt + 2.7, (0.25 * self.top).max(3.8 * k_ * FL + 7.0).min(48.0) - 2.7) }
    }
    /// The plant room in one fixed grey: a box of rods, a louvred lid, big fans.
    fn plant(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        let h = 2.7;
        if !self.m.near() { // one box, its lid in the tone of louvres and gaps
            self.m.bx("PlantFar", x0 + 0.05, y0 + 0.05, z, x1 - 0.05, y1 - 0.05, z + h, "bt");
            self.floor("LidFar", x0 + 0.05, y0 + 0.05, x1 - 0.05, y1 - 0.05, z + h);
        } else {
        self.m.bx("Dark", x0 + 0.3, y0 + 0.3, z, x1 - 0.3, y1 - 0.3, z + h - 0.35, "b");
        for e in edges(&rect(x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1)) {
            let w = Front::wall(e.a, [e.a[0] + e.d[0] * e.l, e.a[1] + e.d[1] * e.l], 2.4);
            for i in 0..5 { self.rod(&w, "Plant", -0.05, e.l + 0.05, 0.0, z + 0.2 + i as f64 * (h - 0.4) / 4.0, 0.12, 1) }
            for i in 0..=w.n { let u = (e.l - 0.05).min((w.b * i as f64).max(0.05)); self.b(&w, "Plant", u - 0.06, u + 0.06, -0.2, -0.05, z, z + h, "b") }
        }
        for q in [[x0, y0, x1, y0 + 0.2], [x0, y1 - 0.2, x1, y1], [x0, y0 + 0.2, x0 + 0.2, y1 - 0.2], [x1 - 0.2, y0 + 0.2, x1, y1 - 0.2]] { self.m.bx("Plant", q[0], q[1], z + h - 0.1, q[2], q[3], z + h + 0.12, "") }
        let k = rnd((x1 - x0) / 0.55);
        for i in 1..k { let x = x0 + (x1 - x0) * i as f64 / k as f64; self.m.bx("Plant", x - 0.1, y0 + 0.2, z + h - 0.08, x + 0.1, y1 - 0.2, z + h + 0.04, "bfk") }
        }
        let l = x1 - x0;
        let k = if l >= 10.5 { 4 } else { 2 };
        let r = ((y1 - y0) * 0.36).min(l / k as f64 * 0.36);
        let cy = (y0 + y1) / 2.0;
        for i in 0..k {
            let cx = x0 + l * (i as f64 + 0.5) / k as f64;
            let n = self.m.pick(14, 8, 4);
            let q = |r: f64| ngon(cx, cy, r, n, 0.0);
            if !self.m.near() { if self.m.l == 1 { self.m.prism("Plant", &q(r), z + h, z + h + 0.5, Some("LidFar"), None) } continue }
            let (t0, t1) = (z + h + 0.5, z + h + 0.36);
            self.m.prism("Plant", &q(r), z + h - 0.05, t0, None, None);
            let (a, b) = (q(r), q(r * 0.84));
            for j in 0..14 {
                let e = (j + 1) % 14;
                self.m.quad("Plant", at(a[j], t0), at(a[e], t0), at(b[e], t0), at(b[j], t0));
                self.m.quad("Plant", at(b[e], t1), at(b[j], t1), at(b[j], t0), at(b[e], t0));
            }
            let p: Vec<V3> = b.iter().map(|p| at(*p, t1)).collect();
            self.m.poly("Dark", &p);
            self.m.prism("Plant", &q(r * 0.2), t1, z + h + 0.46, Some("Plant"), None);
            for j in 0..5 {
                let t = 2.0 * PI * j as f64 / 5.0 + i as f64;
                self.bar("Plant", [cx + t.cos() * r * 0.15, cy + t.sin() * r * 0.15, z + h + 0.41], [cx + t.cos() * r * 0.8, cy + t.sin() * r * 0.8, z + h + 0.41], 0.22, 0.05, UP, "bt");
            }
        }
    }
    fn mast(&mut self, x: f64, y: f64, z: f64, h: f64) {
        let k = (h / 26.0).sqrt().clamp(0.8, 1.35); // a taller one is stouter
        let n = self.m.pick(8, 6, 4);
        let q = |r: f64| ngon(x, y, r * k, n, 0.5);
        if self.m.l == 2 { self.m.loft("Steel", &q(0.55), &q(0.12), z, z + h); return }
        let r: [V2; 6] = [[0.62, 0.0], [0.46, 0.34], [0.36, 0.34], [0.27, 0.70], [0.17, 0.70], [0.07, 1.0]];
        for w in r.windows(2) {
            let ([a, s], [b, t]) = (w[0], w[1]);
            if t > s { self.m.loft("Steel", &q(a), &q(b), z + h * s, z + h * t) } else { self.m.prism("Steel", &q(a + 0.12), z + h * s - 0.18, z + h * s + 0.12, Some("Steel"), Some("Steel")) }
        }
        self.m.prism("Steel", &q(0.95), z, z + 0.4, Some("Steel"), None);
    }

    // ------------------------------------------------------------------ terraces on the steps
    fn bench(&mut self, x: f64, y: f64, z: f64, ew: bool) {
        let (a, b) = if ew { (0.25, 1.0) } else { (1.0, 0.25) };
        self.m.bx("Warm", x - a, y - b, z + 0.32, x + a, y + b, z + 0.46, "");
        self.m.bx("Stone", x - a * 0.7, y - b * 0.7, z, x + a * 0.7, y + b * 0.7, z + 0.32, "b");
    }
    fn lawn(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        let (lx, ly) = (x1 - x0, y1 - y0);
        if lx < 1.0 || ly < 0.8 { return }
        let long = lx >= ly;
        let l = lx.max(ly);
        let n = ((l + 1.4) / 11.0).ceil().max(1.0);
        let st = (l + 1.4) / n;
        for i in 0..n as i64 {
            let (a, b) = (st * i as f64, st * (i + 1) as f64 - 1.4);
            let [p, q, r, t] = if long { [x0 + a, y0, x0 + b, y1] } else { [x0, y0 + a, x1, y0 + b] };
            self.m.bx("Stone", p, q, z, r, t, z + 0.16, "b");
            self.floor("Lawn", p + 0.18, q + 0.18, r - 0.18, t - 0.18, z + 0.19);
            if lx.min(ly) > 4.5 { let c = if i % 2 == 0 { [p + 1.7, t - 1.7] } else { [r - 1.7, q + 1.7] }; self.tree(c[0], c[1], z + 0.19, 4.2, 18) }
        }
    }
    /// One planter a bay along an edge from a to b; `line` is the inner face of the parapet, `out` its side; a tree in every second one.
    #[allow(clippy::too_many_arguments)]
    fn edgebeds(&mut self, a: f64, b: f64, n: i64, line: f64, out: f64, z: f64, ew: bool, w: f64, first: i64) {
        let st = (b - a) / n as f64;
        if self.m.l == 2 && n > 0 { // one long bed
            let (l, m) = ord(line - out * 0.12, line - out * (0.12 + w));
            if ew { self.planter(l, a + 0.3, m, b - 0.3, z, 0.5, 0.6) } else { self.planter(a + 0.3, l, b - 0.3, m, z, 0.5, 0.6) }
        }
        for i in 0..n {
            let (p, q) = (a + st * i as f64 + 0.3, a + st * (i + 1) as f64 - 0.3);
            let (l, m) = ord(line - out * 0.12, line - out * (0.12 + w));
            if self.m.l == 2 { } else if ew { self.planter(l, p, m, q, z, 0.5, 0.6) } else { self.planter(p, l, q, m, z, 0.5, 0.6) }
            if i % 2 == first {
                let c = if ew { [(l + m) / 2.0, (p + q) / 2.0] } else { [(p + q) / 2.0, (l + m) / 2.0] };
                let h = 3.3 + 0.5 * self.r.random();
                self.tree(c[0], c[1], z + 0.45, h, if self.nx + self.ny > 20 { 8 } else { 10 });
            }
        }
    }
    /// A long glass ridge over the hall below, on a kerb, with white ribs.
    fn skylight(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        let (h0, h1) = (0.6, 1.9);
        let ym = (y0 + y1) / 2.0;
        self.m.bx("Stone", x0 - 0.2, y0 - 0.2, z, x1 + 0.2, y1 + 0.2, z + h0, "b");
        for (a, sy) in [(y0, -1), (y1, 1)] {
            let mut p = [[x0, a, z + h0 + 0.02], [x1, a, z + h0 + 0.02], [x1, ym, z + h1], [x0, ym, z + h1]];
            let mut u = [[x0, 0.9], [x1, 0.9], [x1, 3.4], [x0, 3.4]];
            if sy > 0 { p.reverse(); u.reverse() }
            self.m.poly_uv("Glass", &p, &u, [x1 - x0, self.top]);
        }
        self.m.poly("Steel", &[[x0, y1, z + h0], [x0, y0, z + h0], [x0, ym, z + h1]]);
        self.m.poly("Steel", &[[x1, y0, z + h0], [x1, y1, z + h0], [x1, ym, z + h1]]);
        let n = rnd((x1 - x0) / 1.6).max(2);
        self.m.bx("Steel", x0 - 0.1, ym - 0.12, z + h1 - 0.04, x1 + 0.1, ym + 0.12, z + h1 + 0.12, "");
        for i in 0..=n {
            if !self.m.near() { break }
            let x = x0 + (x1 - x0) * i as f64 / n as f64;
            for (a, sy) in [(y0, -1.0), (y1, 1.0)] { self.bar("Steel", [x, a + sy * 0.05, z + h0 + 0.02], [x, ym + sy * 0.05, z + h1 + 0.02], 0.16, 0.1, [0.0, sy, 1.0], "") }
        }
    }
    fn terrace(&mut self, a: &Tier, b: &Tier) {
        let z = a.fb as f64 * FL + 0.03;
        let (bx, by) = (self.bx, self.by);
        let (x0, x1, y0, y1) = (self.x(a.i0), self.x(a.i1), self.y(a.j0), self.y(a.j1));
        let (dx, dy) = (a.i1 - b.i1, b.j0 - a.j0);
        let (nx, ny) = (a.i1 - a.i0, a.j1 - a.j0);
        self.edgebeds(x0 + bx, x1 - bx, nx - 2, y0, -1.0, z, false, 1.15, 0);
        self.edgebeds(y0 + by, y1 - by, ny - 2, x1, 1.0, z, true, if dx == 1 { 1.0 } else { 1.15 }, 0);
        if a.i0 == b.i0 && dy > 1 { self.edgebeds(y0 + by, y0 + by * dy as f64, dy - 1, x0, -1.0, z, true, 1.0, 1) }
        // the open floor in front of the tower (south), then beside it (east)
        let (fy0, fy1) = (y0 + 1.35, self.y(b.j0));
        let nb = ((nx - 2) / 2).max(1);
        if dy >= 3 {
            let m = fy0 + 1.6;
            let d = fy1 - m;
            self.skylight(x0 + bx + 0.9, fy1 - 3.9, x1 - bx - 1.4, fy1 - 1.7, z);
            if d > 5.4 { self.lawn(x0 + bx + 0.9, m, x1 - bx - 1.4, fy1 - 5.3, z) }
            for i in 0..nb { self.bench(x0 + bx * (2 + 2 * i) as f64, y0 + 2.0, z, false) }
        } else {
            for i in 0..nb { self.bench(x0 + bx * (2 + 2 * i) as f64, y0 + 2.0, z, false) }
            if dy == 2 && fy1 - fy0 > 4.0 { self.lawn(x0 + bx + 0.6, fy1 - 2.9, x1 - bx * 2.0 - 0.4, fy1 - 1.3, z) }
        }
        let my = (y0 + y1) / 2.0;
        if dx >= 3 {
            let (m0, m1) = (self.x(b.i1) + 1.6, x1 - 3.2);
            if m1 - m0 > 3.0 {
                self.skylight(m0, my - 3.6, m1, my - 1.4, z);
                self.lawn(m0, my + 0.4, m1, (y1 - by - 1.2).min(my + 7.5), z);
                self.edgebeds(self.x(b.i1) + 0.8, x1 - bx, (dx - 1).max(1), y1, 1.0, z, false, 1.15, 0);
            }
            for q in [-1.0, 1.0] { self.bench(x1 - 2.0, my + q * by, z, true) }
        } else {
            for q in [-1.0, 1.0] { self.bench(x1 - 1.75, (y0 + y1) / 2.0 + q * by * 1.5, z, true) }
        }
    }
}

// ---------------------------------------------------------------------- the ground
/// Bays 1..n-1 of a front as shops of two bays; an odd bay, or a middle pair when asked, is the way in to the offices.
fn split(n: i64, entry: bool) -> Vec<(i64, i64, bool)> {
    let m = n - 2;
    let k = m / 2;
    let mut l: Vec<i64> = vec![];
    if m % 2 != 0 { for _ in 0..(k + 1) / 2 { l.push(2) } l.push(1); for _ in 0..k / 2 { l.push(2) } }
    else if entry { for _ in 0..k / 2 { l.push(2) } l.push(-2); for _ in 0..k - 1 - k / 2 { l.push(2) } }
    else { for _ in 0..k { l.push(2) } }
    let mut i = 1;
    l.iter().map(|w| { let a = i; i += w.abs(); (a, i, *w != 2) }).collect()
}
/// Does a rod lie on eighth t of a floor, in a screen from a to b? Rods gather to a band at every slab, from just below it
/// to the sill, and leave the windows open; they thicken to a closed top storey, and are
/// slimmer in the middle of a tall screen.
fn band(t: i64, a: i64, b: i64) -> bool {
    let p = t.rem_euclid(8);
    let (foot, head) = (t - a, b - 1 - t);
    if (b - a >= 24 && head < 8) || foot < 2 { return true }
    let tall = b - a >= 48;
    if tall && head < 16 { p < 5 } else if tall && foot >= 16 && head >= 24 { p < 2 } else { p < 3 }
}
/// m bays in pairs, the same from both ends: an odd one goes to the middle.
fn pairs(m: i64) -> Vec<i64> {
    let half = if m % 2 == 0 { m / 2 } else { (m - 3).max(0) / 2 };
    let mut l: Vec<i64> = vec![0];
    if m % 2 == 0 { return (0..=half).map(|i| i * 2).collect() }
    if half % 2 == 0 { let mut i = 0; while i < half { i += 2; l.push(i) } i += 3; l.push(i.min(m)); while i < m { i += 2; l.push(i) } }
    else { let mut i = 0; while i <= half { i += 2; l.push(i) } i += 1; l.push(i); while i < m { i += 2; l.push(i) } }
    l
}
fn lines(n: i64) -> Vec<f64> {
    let c = n as f64 / 2.0;
    let mut s = if n % 2 != 0 { 1.5 } else { 1.0 };
    let mut l = vec![];
    while c + s <= n as f64 - 1.0 + 1e-6 { l.push(c - s); l.push(c + s); s += 2.0 }
    l.sort_by(|a, b| a.partial_cmp(b).unwrap());
    l
}
const TINT: [(&str, &str); 3] = [("Warm", "Stone"), ("Post", "Stone"), ("Fern", "Stone")];
const H1: f64 = 3.72;
const HD: f64 = 2.95;
const DP: f64 = 2.4;
/// The street level: heights shared by its parts.
struct Gd { pz: f64, zt: f64 }

impl S<'_> {
    fn ground(&mut self, t0: &Tier, w: f64, d: f64) {
        let (x0, x1, y0, y1) = (self.x(0), self.x(self.nx), self.y(0), self.y(self.ny));
        let (nx, ny, bx, by, gr) = (self.nx, self.ny, self.bx, self.by, self.gr);
        let sg = self.sideset(t0);
        let z0 = G as f64 * FL;
        let zt = z0 - 0.32;
        // how far the ground floor glass stands behind the front (on a narrow lot less than the cut corners do)
        let ig = (if gr == 2 { 1.15f64 } else { 1.75 }).min(bx.min(by) - 0.12);
        let pz = if gr == 1 { 0.45 } else { 0.14 }; // floor level
        let g = Gd { pz, zt };
        self.m.bx("Pave", -w / 2.0, -d / 2.0, 0.0, w / 2.0, d / 2.0, 0.14, "b");
        self.info.pave = 0.14;
        self.info.foot = crate::Foot { floors: G as u32, z: G as f64 * FL, each: FL };
        if gr == 1 { for (q, z) in [(0.32, 0.30), (0.64, 0.45)] { self.m.bx("Pave", -w / 2.0 + q, -d / 2.0 + q, z - 0.16, w / 2.0 - q, d / 2.0 - q, z, "b") } }
        let spl: Vec<_> = sg.iter().map(|s| split(s.n, (s.k == 'S' && nx % 2 == 0 && nx >= 8) || (s.k == 'E' && nx % 2 == 0 && nx < 8 && ny % 2 == 0))).collect();
        // ---- ceiling, edge beam under each screen, columns on plinths with lamps
        let r0 = cross_([x0, y0, x1, y1], bx, by, [0.0; 4]);
        let p: Vec<V3> = r0.iter().rev().map(|p| at(*p, z0 - 0.30)).collect();
        self.m.poly("Soffit", &p);
        for (q, e) in edges(&r0).iter().enumerate() {
            let k = 0.02 * (q % 3) as f64;
            let c = [e.a[0] + e.d[0] * e.l / 2.0 - e.o[0] * 0.1, e.a[1] + e.d[1] * e.l / 2.0 - e.o[1] * 0.1, z0 - 0.55 + k];
            self.m.obox("Steel", c, at(e.d, 0.0), [-e.o[0], -e.o[1], 0.0], UP, e.l, 0.36, 0.57 - k, "");
        }
        for (si, s) in sg.iter().enumerate() {
            let (u0, u1) = (s.b - OV, s.l - s.b + OV);
            self.flat(s, "Soffit", u0, u1, 0.02, 0.74, z0 - 0.14, true);
            self.flat(s, "Post", u0, u1, 0.02, 0.74, z0 - 0.135, false);
            self.b(s, "Steel", u0 - 0.02, u1 + 0.02, 0.74, 1.08, z0 - 0.50, z0 - 0.07, "");
            let l: Vec<f64> = if gr == 2 {
                let mut l: Vec<i64> = spl[si].iter().flat_map(|q| [q.0, q.1]).collect();
                l.sort(); l.dedup();
                l.iter().map(|i| *i as f64).collect()
            } else if gr == 3 && s.k == 'S' { (1..nx).filter(|i| (i - nx + 3).rem_euclid(2) == 0).map(|i| i as f64).collect() } else { lines(s.n) };
            for i in l {
                let u = s.b * i;
                let c = s.p(u, -0.42);
                let r = if gr != 2 { 0.36 } else { 0.26 };
                let k = self.m.pick(12, 8, 4);
                self.m.prism("Steel", &ngon(c[0], c[1], r, k, 0.5), pz + 0.2, z0 - 0.29, None, None);
                if self.m.mid() { self.m.prism("Stone", &ngon(c[0], c[1], r + 0.13, k, 0.5), pz - 0.05, pz + 0.32, Some("Stone"), None) }
                self.b(s, "Light", u - 0.07, u + 0.07, -0.42 + r - 0.02, -0.42 + r + 0.10, 2.7, 3.3, "");
                self.b(s, "Dark", u - 0.1, u + 0.1, -0.42 + r - 0.03, -0.42 + r + 0.14, 3.3, 3.38, "");
            }
            for i in 1..s.n - 1 { let i = i as f64; self.b(s, "Light", s.b * i + 0.7, s.b * (i + 1.0) - 0.7, -1.02, -0.88, z0 - 0.36, z0 - 0.31, "t") }
        }
        for sx in [-1.0, 1.0] {
            for sy in [-1.0, 1.0] {
                let (px, py) = (sx * (x1 - 0.3), sy * (y1 - 0.3));
                self.m.bx("Stone", px - 0.42, py - 0.42, pz - 0.05, px + 0.42, py + 0.42, 0.62, "b");
                if !(gr == 3 && sx > 0.0 && sy < 0.0) { self.notch(t0, sx, sy, z0 - 0.02, false, true, 0.5) }
            }
        }
        // ---- the plan of the ground floor; the court takes the south east corner: bays ce..NX, rows 0..cj
        let ce = nx - 3;
        let cj = rnd(ny as f64 * 0.36).max(3);
        let (xce, ycj) = (self.x(ce), self.y(cj));
        let r: Vec<V2> = match gr {
            1 => cross_([x0, y0, x1, y1], bx, by, [ig; 4]),
            2 => vec![[x0 + bx, y0 + ig], [x1 - bx, y0 + ig], [x1 - ig, y0 + by], [x1 - ig, y1 - by], [x1 - bx, y1 - ig], [x0 + bx, y1 - ig], [x0 + ig, y1 - by], [x0 + ig, y0 + by]],
            _ => { let q = 0.2; vec![[x0 + bx, y0 + ig], [xce - q, y0 + ig], [xce - q, ycj + q], [x1 - ig, ycj + q], [x1 - ig, y1 - by], [x1 - bx, y1 - by], [x1 - bx, y1 - ig], [x0 + bx, y1 - ig], [x0 + bx, y1 - by], [x0 + ig, y1 - by], [x0 + ig, y0 + by], [x0 + bx, y0 + by]] }
        };
        let n = r.len();
        self.info.area += (0..n).map(|i| r[i][0] * r[(i + 1) % n][1] - r[(i + 1) % n][0] * r[i][1]).sum::<f64>().abs() / 2.0 * G as f64;
        let wl: Vec<Front> = (0..n).map(|i| Front::wall(r[i], r[(i + 1) % n], 3.1)).collect();
        let p: Vec<V3> = r.iter().map(|p| at(*p, pz + 0.02)).collect();
        self.m.poly(if gr != 1 { "Soffit" } else { "Stone" }, &p);
        if gr == 2 { self.shops(&g, &sg, &spl, &wl) } else { self.lobby(&g, &sg, &wl, [x0, y0, x1, y1], ig, ce, cj) }
        if gr == 3 { self.court(pz, [xce, y0, x1, ycj]) }
    }
    /// A pair of glazed doors in a frame, with long handles and a mat.
    #[allow(clippy::too_many_arguments)]
    fn door2(&mut self, w: &Front, u: f64, wd: f64, v: f64, z: f64, mat: &str, h: f64) {
        let (a, b) = (u - wd / 2.0, u + wd / 2.0);
        self.wall(w, "Glass", a, b, v - 0.05, z, z + h);
        for q in [a, b] { self.b(w, mat, q - 0.06, q + 0.06, v - 0.12, v + 0.08, z, z + h + 0.1, "b") }
        self.b(w, mat, a, b, v - 0.12, v + 0.08, z + h, z + h + 0.12, "lr");
        self.b(w, mat, a, b, v - 0.05, v + 0.03, z, z + 0.22, "blr");
        self.b(w, mat, u - 0.05, u + 0.05, v - 0.05, v + 0.035, z + 0.01, z + h, "bt");
        for q in [-1.0, 1.0] { self.b(w, "Light", u + q * 0.17 - 0.03, u + q * 0.17 + 0.03, v + 0.03, v + 0.10, z + 0.75, z + 1.9, "") }
        self.b(w, "Dark", a + 0.1, b - 0.1, v + 0.12, v + 0.95, z, z + 0.03, "b");
    }
    /// Clear glass: only its thin frame is drawn, the warm room behind shows through; gap: left out for the entrance.
    fn clear(&mut self, g: &Gd, w: &Front, gap: Option<(f64, f64)>) {
        let (pz, zt) = (g.pz, g.zt);
        for i in 0..=w.n {
            let u = w.l * i as f64 / w.n as f64;
            let z = if gap.is_some_and(|g| g.0 - 0.1 < u && u < g.1 + 0.1) { pz + 3.5 } else { pz };
            self.b(w, "Dark", u - 0.04, u + 0.04, -0.12, 0.04, z, zt, "bt");
        }
        for z in [pz + 3.5, zt - 0.1] { self.b(w, "Dark", 0.0, w.l, -0.10, 0.03, z, z + 0.09, "") }
        let spans = match gap { Some(q) => vec![(0.0, q.0), (q.1, w.l)], None => vec![(0.0, w.l)] };
        for (a, b) in spans { self.b(w, "Stone", a, b, -0.12, 0.05, pz, pz + 0.18, "b") }
    }
    /// A light portal: a revolving door between two side doors.
    fn entrance(&mut self, z: f64, w: &Front, c: f64, wd: f64, drum: bool) {
        let (a, b) = (c - wd / 2.0, c + wd / 2.0);
        for q in [a, b] { self.b(w, "Steel", q - 0.16, q + 0.16, -0.4, 0.35, z, z + 3.05, "bt") }
        self.b(w, "Steel", a - 0.16, b + 0.16, -0.4, 0.35, z + 3.05, z + 3.55, "");
        if drum && wd > 4.6 && self.m.near() {
            let r = 1.25;
            let c0 = w.p(c, 0.05);
            let p = ngon(c0[0], c0[1], r, 12, 0.5);
            self.m.prism("Steel", &ngon(c0[0], c0[1], r + 0.1, 12, 0.5), z + 2.45, z + 3.05, Some("Steel"), Some("Soffit"));
            self.m.prism("Stone", &ngon(c0[0], c0[1], r + 0.05, 12, 0.5), z, z + 0.03, Some("Stone"), None);
            for i in 0..12 {
                let (s, e) = (p[i], p[(i + 1) % 12]);
                let m = [(s[0] + e[0]) / 2.0 - c0[0], (s[1] + e[1]) / 2.0 - c0[1]];
                let f = (m[0] * w.o[0] + m[1] * w.o[1]) / r;
                self.m.bx("Steel", s[0] - 0.04, s[1] - 0.04, z, s[0] + 0.04, s[1] + 0.04, z + 2.45, "bt");
                if f.abs() < 0.72 { self.glass("Glass", s, e, z + 0.03, z + 2.45, 0.0); self.glass("Glass", e, s, z + 0.03, z + 2.45, 0.03) }
            }
            for t in [0.5f64, 2.07] {
                let d = [t.cos() * r * 0.9, t.sin() * r * 0.9];
                let (s, e) = ([c0[0] - d[0], c0[1] - d[1]], [c0[0] + d[0], c0[1] + d[1]]);
                self.glass("Glass", s, e, z + 0.05, z + 2.4, -0.02);
                self.glass("Glass", e, s, z + 0.05, z + 2.4, -0.02);
                let w2 = Front::wall(s, e, 3.1);
                self.b(&w2, "Steel", 0.0, w2.l, -0.05, 0.05, z + 1.0, z + 1.1, "");
            }
            let sd = wd / 2.0 - r - 0.35;
            for q in [-1.0, 1.0] { self.door2(w, c + q * (r + 0.12 + sd / 2.0), sd, -0.02, z, "Steel", 2.6) }
            for q in [-1.0, 1.0] { let u = c + q * (wd / 2.0 - 0.17); self.b(w, "Steel", u - 0.1, u + 0.1, -0.1, 0.06, z, z + 3.05, "bt") }
        } else {
            let k = if wd > 3.4 { 2 } else { 1 };
            for i in 0..k { self.door2(w, c + (i as f64 - (k as f64 - 1.0) / 2.0) * wd / k as f64, wd / k as f64 - 0.3, -0.02, z, "Steel", 2.6) }
        }
        self.wall(w, "Glass", a + 0.16, b - 0.16, -0.12, z + 2.7, z + 3.05);
    }
    /// The warm core behind the glass: upright ribs, a cove of light, lift doors.
    fn room(&mut self, g: &Gd, p: &[V2]) {
        let (pz, zt) = (g.pz, g.zt);
        for e in edges(p) {
            let w = Front::wall(e.a, [e.a[0] + e.d[0] * e.l, e.a[1] + e.d[1] * e.l], 1.55);
            let l = e.l;
            self.wall(&w, "Warm", 0.0, l, 0.0, pz, zt);
            self.b(&w, "Light", 0.05, l - 0.05, 0.01, 0.09, zt - 0.5, zt - 0.25, "k");
            if l < 1.2 || !self.m.near() { continue }
            for i in 1..w.n {
                let u = w.b * i as f64;
                if i % 4 == 2 && l > 6.0 {
                    self.b(&w, "Dark", u - 0.6, u + 0.6, 0.0, 0.05, pz, pz + 2.5, "bk");
                    self.b(&w, "Steel", u - 0.72, u + 0.72, 0.0, 0.08, pz + 2.5, pz + 2.62, "k");
                    self.b(&w, "Steel", u - 0.02, u + 0.02, 0.05, 0.07, pz, pz + 2.5, "k");
                } else { self.b(&w, "Deep", u - 0.13, u + 0.13, 0.0, 0.16, pz, zt - 0.55, "btk") }
            }
        }
    }
    /// A long thin glass canopy on white ribs, hung from the columns at its two ends.
    fn canopy(&mut self, s: &Front, u0: f64, u1: f64, z: f64, va: f64, vb: f64) {
        let n = rnd((u1 - u0) / 1.5).max(2);
        self.b(s, "Steel", u0, u1, vb - 0.12, vb, z - 0.06, z + 0.18, "");
        self.b(s, "Steel", u0, u1, va, va + 0.09, z - 0.02, z + 0.16, "");
        for i in 0..=n { let u = u0 + 0.05 + (u1 - u0 - 0.1) * i as f64 / n as f64; self.b(s, "Steel", u - 0.05, u + 0.05, va + 0.09, vb - 0.12, z, z + 0.14, "") }
        self.flat(s, "Glass", u0, u1, va, vb - 0.1, z + 0.10, false);
        self.flat(s, "Soffit", u0, u1, va, vb - 0.1, z + 0.03, true);
        for (u, q) in [(u0 + 0.08, -1.0), (u1 - 0.08, 1.0)] { self.sbar(s, "Steel", [u + q * 0.2, -0.35, z + 2.1], [u, vb - 0.15, z + 0.15], 0.07, 0.07, "bt") }
    }
    #[allow(clippy::too_many_arguments)]
    fn lobby(&mut self, g: &Gd, sg: &[Front; 4], wl: &[Front], q4: [f64; 4], ig: f64, ce: i64, cj: i64) {
        let [x0, y0, x1, y1] = q4;
        let (bx, by, gr, pz) = (self.bx, self.by, self.gr, g.pz);
        let e = 0.5;
        let (a, b, c, d) = (x0 + bx + e, y0 + by + e, x1 - bx - e, y1 - by - e);
        let (li, lo, ri, ti) = (x0 + ig + e, y0 + ig + 0.35, x1 - ig - e, y1 - ig - e);
        let mut desk = None;
        let p: Vec<V2> = if gr == 1 {
            let ys = (y0 + ig + 3.1).max(b);
            let xe = (x1 - ig - 3.1).min(c);
            desk = Some((ys, xe));
            vec![[a, lo], [a + 0.8, lo], [a + 0.8, ys], [xe, ys], [xe, d - 0.8], [x1 - ig - 0.35, d - 0.8], [x1 - ig - 0.35, d], [c, d], [c, ti], [a, ti], [a, d], [li, d], [li, b], [a, b]]
        } else {
            let q = if ce >= 4 { 2.2 } else { 0.9 };
            let xc = (self.x(ce) - 0.2 - q).max(a + 1.2);
            let yc = (self.y(cj) + 0.2 + q).min(d - 0.6);
            let ys = y0 + ig + 2.4;
            vec![[a, lo], [a + 0.4, lo], [a + 0.4, ys], [xc, ys], [xc, yc], [ri, yc], [ri, d], [c, d], [c, ti], [a, ti], [a, d], [li, d], [li, b], [a, b]]
        };
        self.room(g, &p);
        for (i, w) in wl.iter().enumerate() {
            let s = match i { 0 => Some(&sg[0]), 3 if gr != 3 => Some(&sg[1]), 6 => Some(&sg[2]), _ => None };
            let main = i == 0;
            if let (true, 3, Some(s)) = (main, gr, s.filter(|_| w.l < 3.5)) {
                // a narrow lot leaves one bay beside the court: a single pair of doors under a small canopy
                let (u, wd) = (w.l / 2.0, w.l - 0.75);
                self.entrance(pz, w, u, wd, false);
                self.clear(g, w, Some((u - wd / 2.0, u + wd / 2.0)));
                self.info.doors.push(w.p(u, 0.0));
                self.canopy(s, s.b + 0.45, s.b * 2.0 - 0.45, pz + 3.75, -ig + 0.05, 1.05);
                continue;
            }
            let Some(s) = s.filter(|_| w.l >= 3.5 && (main || w.l >= 5.0)) else { self.clear(g, w, None); continue };
            let mut wd = (if main { 6f64 } else { 3.2 }).min(w.l - 0.9);
            let (u, cs, us);
            if gr == 1 || i == 6 { u = w.l / 2.0; cs = (if s.n % 2 != 0 { 1.5 } else { 1.0 }) * s.b; us = s.l / 2.0 }
            else { let e0 = (ce - 2).max(1); us = (e0 + ce) as f64 / 2.0 * s.b; u = us - s.b; cs = (ce - e0) as f64 / 2.0 * s.b }
            if gr == 3 && main { wd = 5.4f64.min(cs * 2.0 - 0.8) }
            self.entrance(pz, w, u, wd, main);
            if i < 4 { self.info.doors.push(w.p(u, 0.0)) }
            self.clear(g, w, Some((u - wd / 2.0, u + wd / 2.0)));
            let hw = if gr == 1 { (cs - 0.42).min(wd / 2.0 + 1.0) } else if main { cs - 0.42 } else { wd / 2.0 + 0.3 };
            self.canopy(s, us - hw, us + hw, pz + 3.75, -ig + 0.05, if main { 1.05 } else { 0.5 });
        }
        if let Some((ys, xe)) = desk {
            // a stone reception desk under a hanging light, seats in the east hall
            let w = Front::wall([a + 0.8, ys], [xe, ys], 3.1);
            let u = w.l * 0.27;
            self.b(&w, "Stone", u - 1.7, u + 1.7, 0.9, 1.6, pz, pz + 1.0, "b");
            self.b(&w, "Warm", u - 1.8, u + 1.8, 0.8, 1.7, pz + 1.0, pz + 1.1, "");
            self.b(&w, "Light", u - 1.6, u + 1.6, 1.15, 1.3, pz + 2.9, pz + 3.02, "");
            let w = Front::wall([xe, ys], [xe, d - 0.8], 3.1);
            let n = rnd(w.l / 5.0).max(2);
            for q in 1..n {
                let u = w.l * q as f64 / n as f64;
                self.b(&w, "Stone", u - 1.1, u + 1.1, 1.0, 1.7, pz, pz + 0.42, "b");
                self.b(&w, "Dark", u - 1.1, u + 1.1, 0.95, 1.75, pz + 0.42, pz + 0.54, "");
            }
        }
    }
    /// Moss, stones, thin trunks and long seats.
    fn court(&mut self, pz: f64, q: [f64; 4]) {
        self.r = Rand::new(11); // the same trees at every level of detail
        let [a, b, c, d] = q;
        let (bx, by) = (self.bx, self.by);
        self.m.bx("Stone", a + 0.35, b + 0.95, pz, c - bx - 0.3, b + 1.35, pz + 0.42, "b");
        self.m.bx("Stone", c - 1.35, b + by + 0.3, pz, c - 0.95, d - 0.2, pz + 0.42, "b");
        self.m.bx("Warm", a + 0.8, b + 0.92, pz + 0.42, (a + 4.6).min(c - bx - 0.4), b + 1.38, pz + 0.52, "b");
        self.m.bx("Warm", c - 1.38, (d - 4.6).max(b + by + 0.4), pz + 0.42, c - 0.92, d - 0.6, pz + 0.52, "b");
        for (u, v, r) in [(0.16, 0.40, 1.5), (0.40, 0.62, 1.9), (0.72, 0.44, 1.8), (0.58, 0.26, 1.3), (0.80, 0.76, 1.5), (0.18, 0.76, 1.2)] {
            let (px, py) = (a + (c - a - 1.2) * u, b + 1.3 + (d - b - 1.6) * v);
            let r = r * 1f64.min((c - a) / 9.6);
            self.blob("Green", [px, py, pz - 0.02], r, r * 0.85, 0.42, 10, 4, 0.08);
        }
        for i in 0..11 {
            let i = i as f64;
            let (u, v) = (0.10 + 0.80 * ((i * 0.618) % 1.0), 0.10 + 0.82 * ((i * 0.382 + 0.13 * i * i) % 1.0));
            let (mut px, mut py) = (a + (c - a - 1.2) * u, b + 1.6 + (d - b - 2.2) * v);
            if px > c - bx && py < b + by { px -= bx * 0.6; py += by * 0.5 }
            let h = 5.2 + self.r.random() * 0.8;
            self.birch(px, py, pz, h, 1.0);
        }
        // three tall ones in the corner that is open to the sky: the court shows from the air too
        let (ox, oy) = (c - bx * 0.52, b + by * 0.52);
        self.blob("Green", [ox, oy, pz - 0.02], bx * 0.46, by * 0.46, 0.5, 10, 4, 0.08);
        for (dx, dy, h) in [(-0.17, 0.14, 11.5), (0.20, 0.20, 10.0), (-0.20, -0.22, 9.0)] { self.birch(ox + bx * dx, oy + by * dy, pz, h, 0.62 * bx.min(by) / 3.1) }
        for i in 0..6 {
            let i = i as f64;
            let (px, py) = (a + 1.0 + (c - a - 2.4) * ((i * 0.38 + 0.2) % 1.0), b + 2.0 + (d - b - 3.0) * ((i * 0.55 + 0.3) % 1.0));
            self.blob("Stone", [px, py, pz + 0.05], 0.42, 0.34, 0.34, 6, 3, 0.2);
        }
    }

    // ---- shops
    fn upper(&mut self, g: &Gd, w: &Front, a: f64, b: f64, n: i64) {
        self.wall(w, "Glass", a, b, -0.1, H1 + 0.5, g.zt);
        self.b(w, "Steel", a, b, -0.2, 0.10, H1, H1 + 0.5, "lr");
        for i in 0..n + (b > w.l - 0.1) as i64 { let u = a + (b - a) * i as f64 / n as f64; self.b(w, "Steel", u - 0.05, u + 0.05, -0.12, 0.03, H1 + 0.5, g.zt, "bt") }
    }
    /// A blank board for a name: nothing stands before it; a line of light below, lamps above.
    fn fascia(&mut self, w: &Front, a: f64, b: f64, m: &str, street: bool) {
        self.b(w, "Dark", a, b, -0.18, 0.02, HD, H1, "lr");
        self.b(w, m, a + 0.30, b - 0.30, 0.02, 0.12, HD + 0.17, H1 - 0.06, "k");
        self.b(w, "Light", a + 0.30, b - 0.30, 0.02, 0.08, HD + 0.07, HD + 0.13, "k");
        self.board(w, (a + b) / 2.0, 0.12, HD + 0.17, H1 - 0.06, b - a - 0.6, street);
        for q in 0..3 {
            let u = a + (b - a) * (q as f64 + 0.5) / 3.0;
            self.sbar(w, "Dark", [u, 0.08, H1 + 0.24], [u, 0.42, H1 + 0.12], 0.05, 0.05, "btk");
            self.b(w, "Light", u - 0.12, u + 0.12, 0.34, 0.5, H1, H1 + 0.10, "k");
        }
    }
    fn board(&mut self, w: &Front, u: f64, v: f64, z0: f64, z1: f64, wd: f64, street: bool) {
        if !street || wd < 1.6 || z1 - z0 < 0.35 { return }
        let p = w.p(u, v);
        self.info.boards.push(Board { x: p[0], y: p[1], z: (z0 + z1) / 2.0, face: w.o[1].atan2(w.o[0]), w: wd, h: z1 - z0 });
    }
    /// A small blade sign over the board, so that it never hides it.
    fn hanging(&mut self, w: &Front, u: f64, m: &str) {
        let h = H1 + 1.24;
        self.b(w, "Dark", u - 0.03, u + 0.03, -0.02, 1.0, h + 0.22, h + 0.28, "");
        self.b(w, "Dark", u - 0.06, u + 0.06, 0.22, 1.0, h - 0.62, h + 0.16, "");
        self.b(w, m, u - 0.09, u + 0.09, 0.30, 0.92, h - 0.54, h + 0.08, "");
        self.b(w, "Soffit", u - 0.11, u + 0.11, 0.47, 0.75, h - 0.37, h - 0.09, "");
    }
    /// One shop two bays wide: a tall pane on a stone riser, a recessed door beside it, a lit room behind.
    #[allow(clippy::too_many_arguments)]
    fn shop(&mut self, g: &Gd, w: &Front, a: f64, b: f64, k: usize, flip: bool, street: bool) {
        let pz = g.pz;
        let (m, m2) = TINT[k % 3];
        let dw = 1.55;
        let (da, db) = if flip { (b - 0.25 - dw, b - 0.25) } else { (a + 0.25, a + 0.25 + dw) };
        let (pa, pb) = if flip { (a + 0.25, da - 0.12) } else { (db + 0.12, b - 0.25) };
        for q in [(a + 0.02, a + 0.25), (b - 0.25, b - 0.02)] { self.b(w, "Steel", q.0, q.1, -0.3, 0.12, pz, HD, "bt") }
        self.fascia(w, a + 0.02, b - 0.02, m, street);
        if self.m.l == 2 {
            if street { self.info.doors.push(w.p((da + db) / 2.0, -0.75)) }
            self.wall(w, "Glass", a, b, -0.1, pz, HD);
            self.b(w, "Stone", pa, pb, -0.1, 0.06, pz, pz + 0.5, "blrk");
            let p = [w.p3(a + 0.36, 1.5, 2.2), w.p3(b - 0.36, 1.5, 2.2), w.p3(b - 0.36, 0.14, HD + 0.04), w.p3(a + 0.36, 0.14, HD + 0.04)];
            self.m.poly(["AwnA", "AwnB", "AwnC"][k % 3], &p); // one plain sheet, down to the foot of its valance
            return;
        }
        self.b(w, "Stone", pa, pb, -0.28, 0.06, pz, pz + 0.5, "b");
        self.b(w, "Dark", pa, pb, -0.12, 0.04, pz + 0.5, pz + 0.58, "lr");
        self.b(w, "Dark", pa, pb, -0.12, 0.04, HD - 0.1, HD, "lrt");
        for q in [pa, pb] { self.b(w, "Dark", q - 0.05, q + 0.05, -0.12, 0.04, pz, HD, "bt") }
        // the door, set back 0.8 m
        let (q0, q1) = if flip { (da, da + 0.08) } else { (db - 0.08, db) };
        self.b(w, "Steel", q0, q1, -0.85, -0.1, pz, HD, "bt");
        let dc = (da + db) / 2.0;
        if street { self.info.doors.push(w.p(dc, -0.75)) }
        self.wall(w, "Glass", da, db, -0.8, pz, HD);
        self.glass("Soffit", w.p(db, -0.87), w.p(da, -0.87), pz, HD, 0.0);
        for q in [da + 0.09, db - 0.09] { self.b(w, m, q - 0.09, q + 0.09, -0.86, -0.70, pz, HD, "bt") }
        self.b(w, m, da, db, -0.86, -0.70, pz + 2.3, pz + 2.42, "lr");
        self.b(w, m, da, db, -0.82, -0.72, pz, pz + 0.3, "blr");
        let h = dc + if flip { -0.45 } else { 0.45 };
        self.b(w, "Light", h - 0.03, h + 0.03, -0.72, -0.62, pz + 0.8, pz + 1.7, "");
        self.b(w, "Dark", da + 0.15, db - 0.15, -0.6, 0.3, pz + 0.02, pz + 0.05, "b");
        // the room
        self.wall(w, "Light", a + 0.05, b - 0.05, -DP, pz, HD + 0.1);
        self.flat(w, "Soffit", a + 0.05, b - 0.05, -DP, 0.0, HD - 0.02, true);
        for q in [(a + 0.03, a + 0.12), (b - 0.12, b - 0.03)] { self.b(w, "Soffit", q.0, q.1, -DP, -0.3, pz, HD, "bt") }
        for i in 0..2 { let u = pa + (pb - pa) * (i as f64 + 0.5) / 2.0; self.b(w, "Light", u - 0.9, u + 0.9, -1.0, -0.8, HD - 0.12, HD - 0.05, "t") }
        self.b(w, "Soffit", pa + 0.05, pb - 0.05, -0.95, -0.28, pz, pz + 0.42, "b");
        if self.m.near() {
        let gd = ["Warm", "Dark", "Fern", "Rod", "Post"];
        for i in 0..5 {
            let u = pa + 0.5 + (pb - pa - 1.0) * i as f64 / 4.0;
            let h = 0.35 + 0.55 * ((k * 7 + i * 3) % 5) as f64 / 4.0;
            self.b(w, gd[(k + i) % 5], u - 0.2, u + 0.2, -0.8, -0.42, pz + 0.42, pz + 0.42 + h, "bk");
        }
        for j in 0..3 {
            let z = pz + 1.0 + 0.62 * j as f64;
            self.b(w, "Warm", pa + 0.2, pb - 0.2, -DP + 0.02, -DP + 0.42, z, z + 0.06, "klr");
            for i in 0..6 {
                let u = pa + 0.5 + (pb - pa - 1.0) * i as f64 / 5.0;
                self.b(w, gd[(k + i * 2 + j) % 5], u - 0.22, u + 0.22, -DP + 0.08, -DP + 0.36, z + 0.06, z + 0.24 + 0.2 * ((i + j + k) % 3) as f64 / 2.0, "bklr");
            }
        }
        }
        // a striped awning the full width of the shop
        let (c0, c1) = (a + 0.36, b - 0.36);
        let n = (2 * rnd((b - a - 0.7) / 1.3) + 1).max(6);
        for i in 0..n {
            let (u0, u1) = (c0 + (c1 - c0) * i as f64 / n as f64, c0 + (c1 - c0) * (i + 1) as f64 / n as f64);
            let mt = if i % 2 == 0 { m } else { m2 };
            let p = [w.p3(u0, 1.5, 2.42), w.p3(u1, 1.5, 2.42), w.p3(u1, 0.14, HD + 0.04), w.p3(u0, 0.14, HD + 0.04)];
            self.m.poly(mt, &p);
            self.b(w, mt, u0, u1, 1.48, 1.52, 2.18, 2.42, "lrtb");
        }
        if self.m.near() {
            let p = [w.p3(c0, 0.14, HD), w.p3(c1, 0.14, HD), w.p3(c1, 1.48, 2.38), w.p3(c0, 1.48, 2.38)];
            self.m.poly("Soffit", &p);
        }
        for u in [c0, c1] { self.sbar(w, "Dark", [u, 0.1, 2.42], [u, 1.5, 2.42], 0.04, 0.04, "") }
        self.hanging(w, if flip { a + 0.02 + 0.55 } else { b - 0.02 - 0.55 }, m);
    }
    fn office(&mut self, g: &Gd, w: &Front, a: f64, b: f64, street: bool) {
        let pz = g.pz;
        self.b(w, "Warm", a + 0.05, b - 0.05, -0.5, -0.3, pz, H1, "lr");
        let c = (a + b) / 2.0;
        let wd = 2.4f64.min(b - a - 0.8);
        self.door2(w, c, wd, -0.2, pz, "Steel", 2.5);
        self.b(w, "Steel", c - wd / 2.0 - 0.35, c + wd / 2.0 + 0.35, -0.3, 1.0, 2.95, 3.12, "");
        self.b(w, "Light", c - wd / 2.0, c + wd / 2.0, 0.2, 0.4, 2.91, 2.95, "t");
        self.b(w, "Dark", c - wd / 2.0, c + wd / 2.0, -0.3, -0.24, 3.2, 3.62, "k");
        self.board(w, c, -0.24, 3.2, 3.62, wd, street);
        if street { self.info.doors.insert(self.ways, w.p(c, -0.2)); self.ways += 1 } // the ways in to the offices come before the shops
        for q in [a + 0.05, b - 0.05] { self.b(w, "Steel", q - 0.1, q + 0.1, -0.5, 0.1, pz, H1, "bt") }
        for q in [-1.0, 1.0] {
            let p = w.p(c + q * (wd / 2.0 + 0.42), 0.35);
            self.m.prism("Stone", &ngon(p[0], p[1], 0.3, 8, 0.5), pz, pz + 0.55, Some("Green"), None);
            self.blob("Green", at(p, pz + 0.85), 0.34, 0.34, 0.42, 7, 4, 0.08);
        }
    }
    /// The corner door, cut across behind the free column.
    fn splay(&mut self, g: &Gd, w: &Front, k: usize) {
        let pz = g.pz;
        let (m, _) = TINT[k % 3];
        let l = w.l;
        let c = l / 2.0;
        let wd = 1.9f64.min(l - 0.9);
        self.wall(w, "Glass", 0.0, l, -0.12, pz, HD);
        self.door2(w, c, wd, -0.06, pz, m, 2.4);
        if k == 2 { self.info.doors.push(w.p(c, -0.06)) }
        for q in [0.1, l - 0.1] { self.b(w, "Steel", q - 0.1, q + 0.1, -0.25, 0.1, pz, g.zt, "bt") }
        for (q, r) in [(0.2, c - wd / 2.0), (c + wd / 2.0, l - 0.2)] { self.b(w, "Stone", q, r, -0.14, 0.05, pz, pz + 0.5, "b") }
        self.fascia(w, 0.2, l - 0.2, m, k == 2);
        self.upper(g, w, 0.0, l, 2);
        self.b(w, "Stone", c - wd / 2.0 - 0.2, c + wd / 2.0 + 0.2, 0.05, 0.7, pz - 0.02, pz + 0.05, "b");
    }
    fn shops(&mut self, g: &Gd, sg: &[Front; 4], spl: &[Vec<(i64, i64, bool)>], wl: &[Front]) {
        let mut k = 0;
        for (wi, w) in wl.iter().enumerate() {
            if wi % 2 != 0 { self.splay(g, w, wi / 2 + 2); continue }
            let s = &sg[wi / 2];
            for &(a, b, off) in &spl[wi / 2] {
                let (a, b) = ((a - 1) as f64 * s.b, (b - 1) as f64 * s.b);
                self.upper(g, w, a, b, if b - a > 4.0 { 2 } else { 1 });
                k += 1;
                if off { self.office(g, w, a, b, wi < 4); self.wall(w, "Soffit", a, b, -0.52, H1 - 0.02, H1 + 0.5) } else { self.shop(g, w, a, b, k, (a + b) / 2.0 > w.l / 2.0, wi < 4) }
            }
        }
    }
}
