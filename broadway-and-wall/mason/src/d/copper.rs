//! COPPER BENDS, after the American Copper Buildings (New York, SHoP, 2017): a solid metal tower in a city of glass. The
//! broad sides wear a skin of copper sheets whose windows, two and two, move a quarter bay aside from course to course
//! and so drift up the wall in long diagonals; the narrow ends are glass with pale floor edges, as if the tower had been
//! sliced from a longer one. SHAPE 1 bend, 2 pair, 3 slanted top. STREET 1 lobby under the lifted metal, 2 shops, 3 passage.
//! GRAIN: a course is one floor under 24 floors, two under 50, three above, so that the weave stays large enough to read.
//! On broad glass ends the metal reaches round the corner here and there and frames a garden (`sky_garden`); the slanted top is
//! cut by long rows of terraces that step down with it (`cascade`).
//! ONE GRID: a wall is cut into modules of some 1.5 m (a window leaf, or a sheet of metal as wide) and courses of one to
//! three floors; every window, slope and opening starts and ends on a module line.
//! HOW IT BENDS: everything is drawn upright and then pushed aside by a distance that depends on the height alone (`bend`):
//! level things stay level, flat faces stay flat, as long as none runs through the fold.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
const REC: f64 = 0.5; // glass behind the metal
const PAR: f64 = 1.15; // parapet
const EDGE: f64 = 0.85; // the metal skin as the glass ends show it
const PZ: f64 = 0.15; // paving

type R4 = [f64; 4];
fn ro(x: f64) -> i64 { round_even(x) as i64 }
fn inset(r: R4, k: f64) -> R4 { [r[0] + k, r[1] + k, r[2] - k, r[3] - k] }
fn ord(r: R4) -> R4 { [r[0].min(r[2]), r[1].min(r[3]), r[0].max(r[2]), r[1].max(r[3])] }
fn wide(r: R4) -> f64 { r[2] - r[0] }
fn deep(r: R4) -> f64 { r[3] - r[1] }
/// the four walls of a rectangle: south, east, north, west
fn sides(r: R4) -> [Edge; 4] {
    let w = |a: V2, d: V2, l: f64| Edge { a, d, o: [d[1], -d[0]], l };
    [w([r[0], r[1]], [1.0, 0.0], wide(r)), w([r[2], r[1]], [0.0, 1.0], deep(r)), w([r[2], r[3]], [-1.0, 0.0], wide(r)), w([r[0], r[3]], [0.0, -1.0], deep(r))]
}
/// the same wall seen from behind
fn flip(s: &Edge) -> Edge { Edge { a: [s.a[0] + s.d[0] * s.l, s.a[1] + s.d[1] * s.l], d: [-s.d[0], -s.d[1]], o: [-s.o[0], -s.o[1]], l: s.l } }
/// a point of wall s: u along it, o in front of it, z up
fn on(s: &Edge, u: f64, o: f64, z: f64) -> V3 { [s.a[0] + s.d[0] * u + s.o[0] * o, s.a[1] + s.d[1] * u + s.o[1] * o, z] }
/// the rectangle between two points of a wall
fn patch(s: &Edge, u0: f64, u1: f64, o0: f64, o1: f64) -> R4 { let (a, b) = (on(s, u0, o0, 0.0), on(s, u1, o1, 0.0)); ord([a[0], a[1], b[0], b[1]]) }
/// what of a face lies above the line a to b (at u0 and u1), or below it
fn clip(p: &[V2], u: V2, z: V2, above: bool) -> Vec<V2> {
    let f = |q: &V2| { let h = z[0] + (z[1] - z[0]) * (q[0] - u[0]) / (u[1] - u[0]); if above { q[1] - h } else { h - q[1] } };
    let mut out = vec![];
    for i in 0..p.len() {
        let (a, b) = (p[i], p[(i + 1) % p.len()]);
        let (fa, fb) = (f(&a), f(&b));
        if fa >= -1e-9 { out.push(a) }
        if (fa > 1e-9 && fb < -1e-9) || (fa < -1e-9 && fb > 1e-9) { out.push(lerp2(a, b, fa / (fa - fb))) }
    }
    out.dedup_by(|a, b| (a[0] - b[0]).abs() + (a[1] - b[1]).abs() < 1e-6);
    out
}

/// Chance by place: every tree and sheet throws its own dice, so all levels of detail agree whatever they leave out.
struct Dice(u64);
impl Dice {
    fn at(x: f64, y: f64, z: f64) -> Dice { let q = |v: f64| (v * 100.0).round() as i64 as u64; Dice(q(x).wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ q(y).wrapping_mul(0xc2b2_ae3d_27d4_eb4f) ^ q(z).wrapping_mul(0x1656_67b1_9e37_79f9)) }
    fn random(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let v = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((v ^ (v >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
}

/// One wall of a body: its module lines, and at each of them where the wall starts and ends.
#[derive(Clone)]
struct Side { e: Edge, us: Vec<f64>, lo: Vec<f64>, hi: Vec<f64> }
impl Side {
    fn flat(&self) -> bool { self.lo.iter().all(|z| (z - self.lo[0]).abs() < 1e-6) }
    fn line(v: &[f64], us: &[f64], u: f64) -> f64 {
        let i = us.windows(2).position(|w| u <= w[1]).unwrap_or(us.len() - 2);
        v[i] + (v[i + 1] - v[i]) * ((u - us[i]) / (us[i + 1] - us[i])).clamp(0.0, 1.0)
    }
    fn lo_at(&self, u: f64) -> f64 { Side::line(&self.lo, &self.us, u) }
}
/// One upright piece of the building: its plan, from where to where, which sides are metal (0 south and north, 1 east
/// and west), which way its windows drift.
#[derive(Clone)]
struct Body { r: R4, z0: f64, z1: f64, cu: usize, drift: i64, rec: f64, sides: Vec<Side>,
    inner: usize, // the side that looks at the other body of a pair (9: none)
}

struct B<'a> {
    m: &'a mut Mesh, n: i64, shape: u8, ground: u8, h: f64,
    fh: i64, hb: f64, hc: f64, // floors and height of the open foot; how high the metal lifts
    q: f64, cf: f64, // a module's width, a course's number of floors
    lot: R4, seed: f64, area: f64, info: Info,
    feet: Vec<(Body, R4)>, // with the ground each has to itself
}

impl B<'_> {
    // ------------------------------------------------------------------------------------------------------ tools
    #[allow(clippy::too_many_arguments)]
    fn bar(&mut self, s: &Edge, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        if u1 - u0 < 0.02 || z1 - z0 < 0.02 { return }
        self.m.obox(mat, on(s, (u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [s.d[0], s.d[1], 0.0], [-s.o[0], -s.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn sq(&mut self, s: &Edge, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) { if u1 - u0 > 0.01 && z1 - z0 > 0.01 { self.up(s, mat, &[[u0, z0], [u1, z0], [u1, z1], [u0, z1]], o) } }
    /// a flat face on wall s, corners (along, up)
    fn up(&mut self, s: &Edge, mat: &str, p: &[V2], o: f64) {
        if p.len() < 3 { return }
        let top = p.iter().fold(0.0f64, |a, q| a.max(q[1]));
        let v: Vec<V3> = p.iter().map(|q| on(s, q[0], o, q[1])).collect();
        self.m.poly_uv(mat, &v, p, if mat == "Glass" { [s.l, top] } else { [0.0; 2] })
    }
    fn flat(&mut self, mat: &str, r: R4, z: f64) { let q = rect(r[0], r[1], r[2], r[3]); let p: Vec<V3> = q.iter().map(|p| at(*p, z)).collect(); self.m.poly_uv(mat, &p, &q, [0.0; 2]) }
    fn under(&mut self, mat: &str, r: R4, z: f64) { let mut q = rect(r[0], r[1], r[2], r[3]); q.reverse(); let p: Vec<V3> = q.iter().map(|p| at(*p, z)).collect(); self.m.poly_uv(mat, &p, &q, [0.0; 2]) }
    /// push everything drawn since `from` aside along x (0) or y (1), by as much as `lean` says for its height
    fn bend(&mut self, from: usize, ax: usize, lean: &[V2]) { for p in &mut self.m.pts[from..] { p[ax] += aside(lean, p[2]) } }

    // --------------------------------------------------------------------------------------------------- planting
    #[allow(clippy::too_many_arguments)]
    fn blob(&mut self, dice: &mut Dice, mat: &str, x: f64, y: f64, z: f64, r: f64, h: f64, n: usize, pr: &[V2]) {
        let mut rings: Vec<Vec<V3>> = vec![];
        for (k, q) in pr.iter().enumerate() {
            rings.push((0..n).map(|i| {
                let t = 2.0 * PI * i as f64 / n as f64 + k as f64 * 0.45;
                [x + t.cos() * r * q[0] * (0.84 + 0.3 * dice.random()), y + t.sin() * r * q[0] * (0.84 + 0.3 * dice.random()), z + q[1] * h]
            }).collect());
        }
        for w in rings.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, w[0][i], w[0][j], w[1][j], w[1][i]) } }
        self.m.poly(mat, &rings[rings.len() - 1]);
    }
    fn tree(&mut self, x: f64, y: f64, z: f64, h: f64, r: f64) {
        const CROWN: [V2; 5] = [[0.35, -1.0], [0.92, -0.5], [1.0, 0.1], [0.62, 0.72], [0.15, 1.0]];
        let mut d = Dice::at(x, y, z);
        let k = 0.88 + 0.24 * d.random();
        let (h, r) = (h * k, r * k);
        let a = d.random() * 6.28;
        let (c, q) = (a.cos(), a.sin());
        let mat = if d.random() < 0.42 { "Leaf" } else { "Green" };
        if self.m.l > 0 {
            if self.m.l == 1 { self.m.bx("Trunk", x - 0.11, y - 0.11, z, x + 0.11, y + 0.11, z + h * 0.62, "bt") }
            let (n, pr): (usize, &[V2]) = self.m.pick((5, &[[0.5, -1.0], [1.05, -0.1], [0.45, 0.9]]), (5, &[[0.5, -1.0], [1.05, -0.1], [0.45, 0.9]]), (4, &[[0.8, -0.9], [0.8, 0.7]]));
            return self.blob(&mut d, mat, x, y, z + h - r * 1.05, r * 1.02, r * 1.05, n, pr);
        }
        self.m.bx("Trunk", x - 0.1, y - 0.1, z, x + 0.1, y + 0.1, z + h * 0.62, "bt");
        self.blob(&mut d, mat, x + c * r * 0.25, y + q * r * 0.25, z + h - r * 0.8, r * 0.88, r * 0.82, 7, &CROWN);
        self.blob(&mut d, mat, x - c * r * 0.5, y - q * r * 0.5, z + h - r * 1.45, r * 0.68, r * 0.6, 7, &CROWN);
    }
    /// a trough with a row of shrubs; trees in it every `trees` metres (0 none)
    fn bed(&mut self, r: R4, z: f64, h: f64, tall: f64, trees: f64) {
        let r = ord(r);
        let (lx, ly) = (wide(r), deep(r));
        if lx.min(ly) < 0.35 { return }
        let along = |t: f64, off: f64| if lx >= ly { [r[0] + lx * t, r[1] + ly * (0.5 + off)] } else { [r[0] + lx * (0.5 + off), r[1] + ly * t] };
        let l = lx.max(ly);
        if self.m.l == 2 { if lx.min(ly) > 0.7 { self.m.bx("Hedge~", r[0], r[1], z, r[2], r[3], z + h + tall * 0.7, "b") } }
        else {
            self.m.bx("Trough", r[0], r[1], z, r[2], r[3], z + h, "b");
            let i = inset(r, 0.1);
            if !self.m.near() { self.m.bx("Hedge~", i[0], i[1], z + h, i[2], i[3], z + h + tall * 0.7, "b") } else {
                self.flat("Soil", i, z + h + 0.03);
                let s = lx.min(ly).min(1.7);
                let rows = ro(lx.min(ly) / 1.5).max(1);
                let k = ro(l / (s * 0.72)).max(1);
                for q in 0..rows { for j in 0..k {
                    let p = along((j as f64 + 0.5) / k as f64, (q as f64 + 0.5) / rows as f64 - 0.5);
                    let mut d = Dice::at(p[0], p[1], z);
                    let mat = if d.random() < 0.6 { "Green" } else { "Leaf" };
                    let (a, b) = (s * (0.42 + 0.1 * d.random()), tall * (0.65 + 0.55 * d.random()));
                    if z > 45.0 { self.blob(&mut d, mat, p[0], p[1], z + h, a, b, 5, &[[0.95, 0.0], [0.62, 0.9]]) } else { self.blob(&mut d, mat, p[0], p[1], z + h, a, b, 6, &[[0.9, 0.0], [1.0, 0.5], [0.45, 0.97]]) }
                } }
            }
        }
        if trees > 0.0 {
            let k = ro(l / trees).max(1);
            for j in 0..k { let p = along((j as f64 + 0.5) / k as f64, 0.0); self.tree(p[0], p[1], z + h, 4.6, (trees * 0.42).min(1.7)) }
        }
    }
    fn bench(&mut self, x: f64, y: f64, z: f64, l: f64, along_x: bool) {
        if !self.m.near() || l < 1.0 { return }
        let (a, b) = if along_x { (l / 2.0, 0.26) } else { (0.26, l / 2.0) };
        self.m.bx("Wood", x - a, y - b, z + 0.38, x + a, y + b, z + 0.5, "");
        for t in [-0.7, 0.7] {
            let (cx, cy) = if along_x { (x + a * t, y) } else { (x, y + b * t) };
            self.m.bx("Dark", cx - 0.16, cy - 0.16, z, cx + 0.16, cy + 0.16, z + 0.38, "bt");
        }
    }
    fn lamp(&mut self, x: f64, y: f64, z: f64) {
        if !self.m.near() { return }
        self.m.bx("Dark", x - 0.07, y - 0.07, z, x + 0.07, y + 0.07, z + 3.3, "b");
        self.m.bx("Lamp", x - 0.17, y - 0.17, z + 3.3, x + 0.17, y + 0.17, z + 3.75, "b");
        self.m.bx("Dark", x - 0.21, y - 0.21, z + 3.75, x + 0.21, y + 0.21, z + 3.83, "");
    }

    // ------------------------------------------------------------------------------------------------------ walls
    /// module lines of a wall l long: a metal edge at both ends, equal modules between
    fn lines(&self, l: f64, metal: bool) -> Vec<f64> {
        let (e, q) = if metal { (0.95 + 0.25 * ((l - 12.0) / 30.0).clamp(0.0, 1.0), self.q) } else { (EDGE, self.q * 1.25) };
        let k = ro((l - 2.0 * e) / q).max(3);
        let q = (l - 2.0 * e) / k as f64;
        std::iter::once(0.0).chain((0..=k).map(|i| e + q * i as f64)).chain([l]).collect()
    }
    /// how high above the foot the metal hangs at u on side k: it lifts at the south east corner (street 1), or parts
    /// in the middle over the passage (street 3)
    fn lift(&self, b: &Body, k: usize, u: f64, l: f64) -> f64 {
        let t = match self.ground {
            1 => { let a = (l * 0.55).max(4.0); match k { 0 => (u - (l - a)) / (a * 0.72), 1 => ((a - u) / (a * 0.72)).max(0.0), _ => 0.0 } }
            3 if k % 2 == b.cu => { let p = self.way(l) / 2.0; 1.0 - ((u - l / 2.0).abs() - p * 0.8) / (p * 1.1) }
            _ => 0.0,
        };
        self.hb + (self.hc - self.hb) * t.clamp(0.0, 1.0)
    }
    /// the width of the passage in a wall l long
    fn way(&self, l: f64) -> f64 { cl(l * 0.34, 4.4, 11.0) }
    #[allow(clippy::too_many_arguments)]
    fn body(&self, r: R4, z0: f64, z1: f64, cu: usize, drift: i64, foot: bool, rec: f64, top: impl Fn(usize, V2) -> f64) -> Body {
        let mut b = Body { r, z0, z1, cu, drift, rec, sides: vec![], inner: 9 };
        for (k, e) in sides(r).into_iter().enumerate() {
            let us = self.lines(e.l, k % 2 == cu);
            let lo = us.iter().map(|u| if foot { self.lift(&b, k, *u, e.l) } else { z0 }).collect();
            let hi = us.iter().map(|u| { let p = on(&e, *u, 0.0, 0.0); top(k, [p[0], p[1]]) }).collect();
            b.sides.push(Side { e, us, lo, hi });
        }
        b
    }
    /// metal on wall w over cells i to j, from z0 to z1, cut by the lines the wall starts and ends on
    #[allow(clippy::too_many_arguments)]
    fn metal(&mut self, w: &Side, mat: &str, i: usize, j: usize, o: f64, z0: f64, z1: f64) {
        if i >= j || z1 - z0 < 0.01 { return }
        let whole = |c: usize| w.lo[c].max(w.lo[c + 1]) <= z0 + 1e-6 && w.hi[c].min(w.hi[c + 1]) >= z1 - 1e-6;
        let mut c = i;
        while c < j {
            if whole(c) {
                let mut e = c + 1;
                while e < j && whole(e) { e += 1 }
                self.sq(&w.e, mat, w.us[c], w.us[e], o, z0, z1);
                c = e;
                continue;
            }
            let (u, v) = (w.us[c], w.us[c + 1]);
            let p = clip(&[[u, z0], [v, z0], [v, z1], [u, z1]], [u, v], [w.lo[c], w.lo[c + 1]], true);
            let p = clip(&p, [u, v], [w.hi[c], w.hi[c + 1]], false);
            self.up(&w.e, mat, &p, o);
            c += 1;
        }
    }
    /// the courses of windows between two heights: from, to, floors. Beside a slope (over `low`) they are at most two
    /// floors high, so that the windows follow it.
    fn courses(&self, z0: f64, z1: f64, low: f64) -> Vec<(f64, f64, i64)> {
        let n = ro((z1 - z0) / FL);
        let tall = ((low - z0) / FL + 0.3).floor().clamp(0.0, n as f64) as i64;
        let k = (tall / self.cf as i64).max((tall > 0) as i64);
        let top = (self.cf as i64).min(2);
        let mut f = 0;
        (0..k).map(|i| tall / k + (i < tall % k) as i64).chain((0..if n > tall { ((n - tall) / top).max(1) } else { 0 }).map(|i| { let (r, k) = (n - tall, ((n - tall) / top).max(1)); r / k + (i < r % k) as i64 })).map(|q| { let a = z0 + f as f64 * FL; f += q; (a, a + q as f64 * FL, q) }).collect()
    }
    /// The copper skin: sheets with windows two and two, each course a module further than the one below.
    fn skin(&mut self, b: &Body, k: usize) {
        let w = b.sides[k].clone();
        let (s, n, l) = (w.e, w.us.len() - 1, self.m.l);
        let top = w.hi.iter().fold(0.0f64, |a, z| a.max(*z));
        let cs = self.courses(b.z0, b.z1, w.hi.iter().fold(b.z1, |a, z| a.min(*z)));
        // on a tall shaft the drift turns half way up
        let turn = if self.n >= 40 && b.z0 == self.hb && self.shape > 1 { cs.len() as i64 / 2 } else { i64::MAX };
        let (sill, head) = if b.rec < REC { (0.5, 0.4) } else { (0.6, 0.42) };
        let phase = (self.seed * 4.0) as i64 + k as i64 * 3;
        let set = if self.cf > 2.5 && n > 19 { 3 } else { 2 }; // a very broad, tall wall has them three and three
        let drift = if k % 2 == 0 { b.drift } else { -b.drift }; // so that both walls a player sees climb the same way
        // from afar the wall of the lower body that looks at the other one is one tone
        let plain = l == 2 && k == b.inner && b.z1 < self.h - 0.1;
        // and so is the foot of the other one's, deep in the slot of a very tall pair
        let deep_in = if l == 2 && k == b.inner && !plain && self.n >= 60 { b.z0 + (self.h - b.z0) * 0.4 } else { b.z0 };
        if l == 2 {
            if deep_in > b.z0 { self.metal(&w, "Skin~", 0, n, 0.0, b.z0, deep_in) }
            self.metal(&w, if plain { "Skin~" } else { "Wall" }, 0, n, 0.0, deep_in, b.z1)
        }
        let mut below = b.z0;
        for (c, &(a, e, q)) in cs.iter().enumerate().take(if plain { 0 } else { usize::MAX }) {
            if a < deep_in - 0.01 { continue }
            let (za, zb) = (a + sill, e - head);
            if l < 2 { self.metal(&w, "Wall", 0, n, 0.0, below, za) }
            below = zb;
            let step = if (c as i64) < turn { c as i64 } else { 2 * turn - c as i64 };
            let open = |j: usize| j > 0 && j + 1 < n && (j as i64 - 1 + drift * step + phase).rem_euclid(2 * set) < set
                && w.lo[j].max(w.lo[j + 1]) + 0.5 <= za && w.hi[j].min(w.hi[j + 1]) - 0.4 >= zb;
            if l == 0 { // the joints between the sheets
                let z0 = if c == 0 { b.z0 } else { a - head };
                for j in 1..n {
                    let free = |z: f64, y: f64| w.lo[j - 1].max(w.lo[j]).max(w.lo[j + 1]) < z - 0.01 && w.hi[j - 1].min(w.hi[j]).min(w.hi[j + 1]) > y + 0.01;
                    let top = if open(j - 1) || open(j) { za } else { zb };
                    if free(z0, top) || (c == 0 && w.flat()) { let u = w.us[j]; self.fine_line(&s, u - 0.025, u + 0.025, z0, top) }
                }
                if c > 0 && w.lo.iter().all(|z| *z < a - 0.01) && w.hi.iter().all(|z| *z > a + 0.01) { self.fine_line(&s, 0.0, s.l, a - 0.025, a + 0.025) }
            }
            let mut j = 0;
            while j < n {
                let o = open(j);
                let mut e = j + 1;
                while e < n && open(e) == o { e += 1 }
                if o { self.window(&s, &w.us[j..=e], za, zb, a, q, k, b.rec) } else if l < 2 {
                    let t = Dice::at(j as f64, c as f64, k as f64 + 0.3).random();
                    self.metal(&w, if l == 1 { "Wall" } else if t < 0.3 { "WallB" } else if t < 0.6 { "WallC" } else { "Wall" }, j, e, 0.0, za, zb)
                }
                j = e;
            }
        }
        if l < 2 { self.metal(&w, "Wall", 0, n, 0.0, below, b.z1) }
        self.metal(&w, "Wall", 0, n, 0.0, b.z1, top)
    }
    fn fine_line(&mut self, s: &Edge, u0: f64, u1: f64, z0: f64, z1: f64) {
        let p = [on(s, u0, 0.02, z0), on(s, u1, 0.02, z0), on(s, u1, 0.02, z1), on(s, u0, 0.02, z1)];
        self.m.close_up(|m| m.quad("Joint", p[0], p[1], p[2], p[3]))
    }
    #[allow(clippy::too_many_arguments)]
    fn window(&mut self, s: &Edge, us: &[f64], za: f64, zb: f64, a: f64, q: i64, k: usize, rec: f64) {
        let (u0, u1) = (us[0], us[us.len() - 1]);
        let left = k % 2 == 0; // the jamb the player looks at leans back and catches the light
        let (g0, g1) = if left { (u0 + 0.4, u1) } else { (u0, u1 - 0.4) };
        // from afar a flat pane as large as what shows of the glass
        if self.m.l == 2 {
            let e = rec * 0.6;
            let (a, b) = if left { (u0 + e, u1) } else { (u0, u1 - e) };
            return self.sq(s, "Win~", a, b, 0.06, za + e, zb);
        }
        self.sq(s, "Glass", g0, g1, -rec, za, zb);
        let p = |u: f64, o: f64, z: f64| on(s, u, o, z);
        self.m.quad("Reveal", p(u0, 0.0, za), p(u1, 0.0, za), p(g1, -rec, za), p(g0, -rec, za));
        self.m.quad("Reveal", p(u0, 0.0, za), p(g0, -rec, za), p(g0, -rec, zb), p(u0, 0.0, zb));
        self.m.quad("Reveal", p(g1, -rec, za), p(u1, 0.0, za), p(u1, 0.0, zb), p(g1, -rec, zb));
        if self.m.near() {
            self.m.quad("Reveal", p(g0, -rec, zb), p(g1, -rec, zb), p(u1, 0.0, zb), p(u0, 0.0, zb));
            let mut d = Dice::at(u0, za, s.a[0] + s.a[1]);
            if d.random() < 0.3 { let t = (zb - za) / q as f64 * (0.3 + 0.6 * d.random()); let (a, b) = if d.random() < 0.5 { (g0, (u0 + u1) / 2.0) } else { (g0, g1) }; self.sq(s, "Blind", a + 0.04, b - 0.04, -rec + 0.03, zb - t, zb - 0.02) }
            for u in &us[1..us.len() - 1] { let u = u + if left { 0.2 } else { -0.2 }; self.bar(s, "Dark", u - 0.07, u + 0.07, -rec, -rec + 0.16, za, zb, "bkt") }
        }
        for f in 1..q { let z = a + f as f64 * FL; if self.m.near() { self.bar(s, "Dark", g0, g1, -rec, -rec + 0.2, z - 0.42, z + 0.42, "klr") } else { self.sq(s, "Dark", g0, g1, -rec + 0.12, z - 0.42, z + 0.42) } }
    }
    /// A glass end: glass from edge to edge, pale floor edges, and round it the metal skin seen in section.
    fn end(&mut self, b: &Body, k: usize) {
        let w = b.sides[k].clone();
        let (s, n, l) = (w.e, w.us.len() - 1, self.m.l);
        let g = if self.m.l == 2 { 0.0 } else { 0.42 };
        let front = if self.m.l == 2 { 0.05 } else { 0.0 };
        let most = w.hi.iter().fold(b.z1, |a, z| a.max(*z));
        // the skin's cut edge at both ends, and a hem where the wall starts or ends on a slope
        for (i, u) in [(0, w.us[1]), (n - 1, w.us[n - 1])] {
            self.metal(&w, "Wall", i, i + 1, 0.0, b.z0, most);
            if l < 2 { let (z0, z1) = (Side::line(&w.lo, &w.us, u), Side::line(&w.hi, &w.us, u)); let e = if i == 0 { Edge { a: { let p = on(&s, u, 0.0, 0.0); [p[0], p[1]] }, d: [-s.o[0], -s.o[1]], o: s.d, l: g } } else { let p = on(&s, u, -g, 0.0); Edge { a: [p[0], p[1]], d: s.o, o: [-s.d[0], -s.d[1]], l: g } }; self.sq(&e, "Reveal", 0.0, g, 0.0, z0, z1) }
        }
        let hem = 0.9;
        let (mut z0, mut z1) = (f64::MAX, 0.0f64);
        for i in 1..n - 1 {
            let (u, v) = (w.us[i], w.us[i + 1]);
            let (a, c, e, f) = (w.lo[i], w.lo[i + 1], w.hi[i], w.hi[i + 1]);
            let sloped = !w.flat();
            let ends = (e - b.z1).abs() + (f - b.z1).abs() > 0.02;
            if sloped {
                self.up(&s, "Wall", &[[u, a], [v, c], [v, c + hem], [u, a + hem]], front);
                if l < 2 { self.m.quad("Reveal", on(&s, u, 0.0, a + hem), on(&s, v, 0.0, c + hem), on(&s, v, -g, c + hem), on(&s, u, -g, a + hem)) }
            }
            if ends { self.up(&s, "Wall", &[[u, e - hem], [v, f - hem], [v, f], [u, e]], front) }
            z0 = z0.min(a.min(c)); z1 = z1.max(e.max(f));
        }
        // glass, floor by floor cut where the wall slopes
        let inner = Side { us: w.us[1..n].to_vec(), lo: w.lo[1..n].to_vec(), hi: w.hi[1..n].iter().map(|z| if self.m.l < 2 && (z - b.z1).abs() > 0.02 { z - 0.4 } else { *z }).collect(), e: s }; // (its top lies behind the hem)
        self.metal(&inner, if l == 2 { "End~" } else { "Glass" }, 0, n - 2, -g, z0, z1);
        let floors = ro((b.z1 - b.z0) / FL);
        for f in !w.flat() as i64..=floors { // (a wall that lifts has its hem there)
            let z = b.z0 + f as f64 * FL;
            let (a, c) = (if f == 0 { z } else { z - 0.27 }, if f == floors { z } else { z + 0.27 });
            // where the floor lies inside the wall, cell by cell
            let mut run: Option<V2> = None;
            for i in 1..n {
                let mut t = [0.0, 1.0];
                if i < n - 1 {
                    for (p, q) in [(a - w.lo[i] + 0.001, a - w.lo[i + 1] + 0.001), (w.hi[i] - c - 0.35 * (f < floors) as i32 as f64 + 0.001, w.hi[i + 1] - c - 0.35 * (f < floors) as i32 as f64 + 0.001)] {
                        if p < 0.0 && q < 0.0 { t = [1.0, 0.0] } else if p < 0.0 { t[0] = f64::max(t[0], p / (p - q)) } else if q < 0.0 { t[1] = f64::min(t[1], p / (p - q)) }
                    }
                } else { t = [1.0, 0.0] }
                let x = |t: f64| w.us[i] + (w.us[(i + 1).min(n)] - w.us[i]) * t;
                if t[1] > t[0] + 0.02 {
                    if let Some(r) = &mut run { if (r[1] - x(t[0])).abs() < 1e-6 { r[1] = x(t[1]); continue } }
                    if let Some(r) = run { self.floor_edge(&s, r, g, a, c, f) }
                    run = Some([x(t[0]), x(t[1])]);
                } else if let Some(r) = run { self.floor_edge(&s, r, g, a, c, f); run = None }
            }
        }
        self.sky_garden(b, &w, k, floors);
        if l == 0 { // blinds drawn here and there behind the glass
            for f in 0..floors { for i in 1..n - 1 {
                let z = b.z0 + f as f64 * FL;
                let mut d = Dice::at(i as f64, f as f64, k as f64 + b.r[0]);
                if d.random() > 0.22 || w.lo[i].max(w.lo[i + 1]) > z + 0.01 || w.hi[i].min(w.hi[i + 1]) < z + FL { continue }
                let t = 0.35 + 0.65 * d.random();
                self.sq(&s, "Blind", w.us[i] + 0.06, w.us[i + 1] - 0.06, -g + 0.03, z + 0.27 + (FL - 0.54) * (1.0 - t), z + FL - 0.27);
            } }
        }
        if l == 0 { for i in 2..n - 1 { let u = w.us[i]; self.bar(&s, "Dark", u - 0.05, u + 0.05, -g, -g + 0.13, w.lo[i], if (w.hi[i] - b.z1).abs() > 0.02 { w.hi[i] - 0.4 } else { w.hi[i] }, "bkt") } }
    }
    /// Gardens in the sky: on a broad glass end the metal reaches round the corner here and there, now at one edge and now
    /// at the other, and frames a balcony several floors high with trees in it.
    fn sky_garden(&mut self, b: &Body, w: &Side, k: usize, floors: i64) {
        let n = w.us.len() as i64 - 3; // bays of glass
        if n < 8 || floors < 12 { return }
        let (s, cf) = (w.e, self.cf as i64);
        let run = ro(cl(s.l * 0.28, 9.0, 15.0) / (w.us[2] - w.us[1])).clamp(3, 6);
        let high = if self.n < 24 { 3 } else if self.n < 50 { 4 } else { 6 };
        let many = ro(floors as f64 / (5.0 * high as f64)).max(1);
        let every = floors as f64 / many as f64;
        for i in 0..many {
            let f = (((every * (i as f64 + 0.36 + 0.3 * self.seed) - high as f64 / 2.0) / self.cf).round() as i64 * cf).clamp(cf, floors - high - 1);
            let first = (i + (k == 3) as i64 + (b.z0 > self.hb) as i64 + (self.seed * 64.0) as i64) % 2 == 0;
            let a = if first { 1 } else { n - run + 1 } as usize;
            let c = a + run as usize;
            let (z0, z1) = (b.z0 + f as f64 * FL, b.z0 + (f + high) as f64 * FL);
            if (a..=c).any(|q| w.lo[q] > z0 - 1.0 || w.hi[q] < z1 + 1.5) { continue }
            let (u0, u1, o, t) = (w.us[a], w.us[c], 1.25, 0.55);
            let far = self.m.l == 2;
            let (l, r) = if first { (0.0, u1 + t) } else { (u0 - t, s.l) };
            self.bar(&s, "Frame", l, r, 0.0, o, z0 - t, z0, if far { "k" } else { "kt" });
            self.bar(&s, "Frame", l, r, 0.0, o, z1, z1 + t, "k");
            for (p, q) in [(l, u0), (u1, r)] { self.bar(&s, "Frame", p, q, 0.0, o, z0, z1, "kbt") }
            if far { self.sq(&s, "Hedge~", u0, u1, 0.3, z0, z0 + 1.6); continue }
            self.flat("Wood", patch(&s, u0, u1, 0.0, o), z0 + 0.01);
            self.bed(patch(&s, u0 + 0.1, u1 - 0.1, 0.1, o - 0.1), z0 + 0.01, 0.5, 0.8, 0.0);
            let trees = ro((u1 - u0) / 2.6).max(2);
            for i in 0..trees { let p = on(&s, u0 + (u1 - u0) * (i as f64 + 0.5) / trees as f64, 0.4, 0.0); self.tree(p[0], p[1], z0 + 0.5, 4.8, 0.98) }
        }
    }
    /// a floor seen from the end; on a tall tower only one in two or three is broad
    #[allow(clippy::too_many_arguments)]
    fn floor_edge(&mut self, s: &Edge, r: V2, g: f64, a: f64, c: f64, f: i64) {
        let broad = f % self.cf as i64 == 0;
        if self.m.l == 2 { if broad { self.sq(s, "Edge", r[0], r[1], 0.06, a, c + 0.42) } return }
        if broad { let c = if self.m.l == 1 && f > 0 { c - 0.05 } else { c }; self.bar(s, "Edge", r[0], r[1], -g, if f == 0 { 0.0 } else { -0.06 }, a, c, if self.m.near() { "klr" } else { "bklr" }) } else { self.bar(s, "Dark", r[0], r[1], -g, -g + 0.12, a, c, "klr") }
    }
    fn walls(&mut self, b: &Body) { for k in 0..4 { if k % 2 == b.cu { self.skin(b, k) } else { self.end(b, k) } } }
    /// where the walls of a body run on above its roof: their top and their inner side
    fn rims(&mut self, b: &Body) {
        let t = 0.42;
        for w in &b.sides {
            let (mut c, n) = (0, w.us.len() - 1);
            while c < n {
                // as far as the edge runs straight
                let slope = |i: usize| (w.hi[i + 1] - w.hi[i]) / (w.us[i + 1] - w.us[i]);
                let (i, a) = (c, w.hi[c]);
                while c + 1 < n && (slope(c + 1) - slope(i)).abs() < 1e-6 { c += 1 }
                c += 1;
                let e = w.hi[c];
                let (u, v) = (w.us[i], w.us[c]);
                if a.max(e) < b.z1 + 0.05 { continue }
                let (p, q) = (u.clamp(t, w.e.l - t), v.clamp(t, w.e.l - t));
                self.m.quad("WallB", on(&w.e, u, 0.0, a), on(&w.e, v, 0.0, e), on(&w.e, q, -t, e), on(&w.e, p, -t, a));
                self.m.quad("WallB", on(&w.e, q, -t, b.z1), on(&w.e, p, -t, b.z1), on(&w.e, p, -t, a), on(&w.e, q, -t, e));
            }
        }
    }
    /// a metal parapet on some sides of a roof
    fn parapet(&mut self, r: R4, z: f64, h: f64, which: [bool; 4]) {
        for (k, s) in sides(r).iter().enumerate() { if which[k] {
            let e = if k % 2 == 1 { [if which[0] { 0.36 } else { 0.0 }, if which[2] { 0.36 } else { 0.0 }] } else { [0.0; 2] };
            let e = if k == 3 { [e[1], e[0]] } else { e };
            self.bar(s, "WallB", e[0], s.l - e[1], -0.36, 0.0, z, z + h, "b")
        } }
    }
}
/// how far to the side things stand at height z
fn aside(lean: &[V2], z: f64) -> f64 {
    if z <= lean[0][0] { return lean[0][1] }
    let i = lean.windows(2).position(|w| z <= w[1][0]).unwrap_or(lean.len() - 2);
    let (a, b) = (lean[i], lean[i + 1]);
    a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0])
}

/// A sloping roof: z = c + x gx + y gy.
#[derive(Clone, Copy)]
struct Plane { c: f64, gx: f64, gy: f64 }
impl Plane { fn z(&self, x: f64, y: f64) -> f64 { self.c + self.gx * x + self.gy * y } }

impl B<'_> {
    // ---------------------------------------------------------------------------------------------------- the tops
    /// a metal sheet on a sloping roof
    fn sheet(&mut self, mat: &str, p: &Plane, r: R4) { let v: Vec<V3> = rect(r[0], r[1], r[2], r[3]).iter().map(|q| [q[0], q[1], p.z(q[0], q[1])]).collect(); self.m.poly(mat, &v) }
    /// the standing seams of a sloping roof, down the slope from sheet to sheet: near by only
    fn seams(&mut self, p: &Plane, r: R4, holes: &[R4], step: f64) {
        if !self.m.near() { return }
        let n = ro(wide(r) / step).max(2);
        for i in 1..n {
            let x = r[0] + wide(r) * i as f64 / n as f64;
            let mut y = r[1];
            let mut h: Vec<&R4> = holes.iter().filter(|h| h[0] - 0.06 < x && x < h[2] + 0.06).collect();
            h.sort_by(|a, b| a[1].total_cmp(&b[1]));
            let mut go = |a: f64, b: f64| if b - a > 0.05 {
                let f = |x: f64, y: f64, z: f64| [x, y, p.z(x, y) + z];
                let (l, q) = (x - 0.05, x + 0.05);
                self.m.quad("WallC", f(l, a, 0.09), f(q, a, 0.09), f(q, b, 0.09), f(l, b, 0.09));
                self.m.quad("Joint", f(q, a, 0.0), f(q, b, 0.0), f(q, b, 0.09), f(q, a, 0.09));
                self.m.quad("Joint", f(l, b, 0.0), f(l, a, 0.0), f(l, a, 0.09), f(l, b, 0.09));
            };
            for h in h { go(y, h[1]); y = h[3] }
            go(y, r[3]);
        }
    }
    /// A place sunk into the sloping roof for the cooling towers.
    fn pit(&mut self, p: &Plane, r: R4) {
        let low = rect(r[0], r[1], r[2], r[3]).iter().map(|q| p.z(q[0], q[1])).fold(f64::MAX, f64::min);
        let z = low - 1.9;
        self.flat("Roof", r, z);
        for s in sides(r) {
            let s = flip(&s); // seen from inside
            let (a, b) = (on(&s, 0.0, 0.0, 0.0), on(&s, s.l, 0.0, 0.0));
            self.up(&s, "Reveal", &[[0.0, z], [s.l, z], [s.l, p.z(b[0], b[1])], [0.0, p.z(a[0], a[1])]], 0.0);
        }
        self.coolers(inset(r, 0.35), z, 2.2)
    }
    /// A long cut in the sloping roof: terraces that step down with it, each with glass behind it, a bed with trees along
    /// its sunny side, and a glass wall down to the next.
    fn cascade(&mut self, p: &Plane, r: R4, step: f64) {
        let n = ro(wide(r) / step).max(1);
        let q = wide(r) / n as f64;
        let far = self.m.l == 2;
        let floor = |i: i64| p.z(r[0] + q * (i + 1) as f64, r[1]) - 1.05;
        let big = wide(self.lot) * deep(self.lot) > 2000.0;
        let many = big && self.n > 20; // from afar a tree on every other terrace
        let glass = if far { "End~" } else { "Glass" };
        for i in 0..n {
            let (c, z) = ([r[0] + q * i as f64, r[1], r[0] + q * (i + 1) as f64, r[3]], floor(i));
            self.flat("Wood", c, z);
            for (k, s) in sides(c).iter().enumerate() {
                if k == 1 && i < n - 1 { continue }
                let s = flip(s); // seen from inside
                let (a, b) = (on(&s, 0.0, 0.0, 0.0), on(&s, s.l, 0.0, 0.0));
                let (za, zb) = if k == 3 && i > 0 { (floor(i - 1), floor(i - 1)) } else { (p.z(a[0], a[1]), p.z(b[0], b[1])) };
                let high = za.min(zb) - z > 2.0;
                self.up(&s, if high { glass } else { "Reveal" }, &[[0.0, z], [s.l, z], [s.l, zb], [0.0, za]], 0.0);
                if high && !(far && many && k == 3) { self.up(&s, "Edge", &[[0.0, za - 0.7], [s.l, zb - 0.7], [s.l, zb - 0.15], [0.0, za - 0.15]], 0.07) }
                if high && self.m.near() { let n = ro(s.l / 1.8).max(1); for i in 0..=n { let t = i as f64 / n as f64; let u = 0.06 + (s.l - 0.12) * t; self.bar(&s, "Dark", u - 0.05, u + 0.05, 0.0, 0.12, z, za + (zb - za) * t - 0.6, "bkt") } }
                // the edge toward the next terrace down
                if k == 3 && i > 0 && !(far && big) { self.bar(&s, "Reveal", 0.0, s.l, -0.3, 0.0, za, za + 0.95, "b") }
            }
            let b = [c[0] + 0.35, c[1] + 0.3, c[2] - 0.45, c[1] + 0.3 + (deep(c) * 0.32).min(1.9)];
            self.bed(b, z, 0.45, 0.85, if far && (q < 4.0 || many) && i % 2 == 1 { 0.0 } else { 3.6 });
            if self.m.near() && q > 3.4 && Dice::at(c[0], c[1], z).random() < 0.6 { self.lounge((c[0] + c[2]) / 2.0, c[3] - 1.2, z) }
        }
    }
    /// two chairs and a table
    fn lounge(&mut self, x: f64, y: f64, z: f64) {
        if !self.m.near() { return }
        self.m.bx("Edge", x - 0.35, y - 0.35, z, x + 0.35, y + 0.35, z + 0.45, "b");
        for q in [-0.95, 0.95] { self.m.bx("Trough", x + q - 0.32, y - 0.35, z, x + q + 0.32, y + 0.35, z + 0.4, "b"); self.m.bx("Trough", x + q * 1.35 - 0.06, y - 0.35, z + 0.4, x + q * 1.35 + 0.06, y + 0.35, z + 0.85, "b") }
    }
    /// a row of cooling towers in a place r
    fn coolers(&mut self, r: R4, z: f64, h: f64) {
        let along = wide(r) >= deep(r);
        let (l, t) = (wide(r).max(deep(r)), wide(r).min(deep(r)));
        let s = (t - 0.5).min(3.0);
        if s < 0.9 { return }
        let k = ((l + 0.4) / (s + 0.9)) as usize;
        for i in 0..k {
            let a = l * (i as f64 + 0.5) / k as f64;
            let (x, y) = if along { (r[0] + a, (r[1] + r[3]) / 2.0) } else { ((r[0] + r[2]) / 2.0, r[1] + a) };
            let q = s / 2.0;
            self.m.bx("Roof", x - q, y - q, z, x + q, y + q, z + h, "b");
            if self.m.l < 2 { let g = ngon(x, y, q * 0.72, self.m.pick(12, 8, 6), 0.0); let v: Vec<V3> = g.iter().map(|p| at(*p, z + h + 0.03)).collect(); self.m.poly("Dark", &v) }
        }
    }
    /// A flat roof of our own: a deck with a bed along its sunny edges, or, left free, the game's.
    fn terrace(&mut self, r: R4, z: f64, south: bool, trees: f64) {
        let (lx, ly) = (wide(r), deep(r));
        if lx.min(ly) < 1.0 { return }
        self.flat("Wood", r, z + 0.05);
        let along_x = lx >= ly;
        let t = (lx.min(ly) * 0.5).min(1.8);
        let i = inset(r, 0.12);
        let q = if along_x { if south { [i[0], i[1], i[2], i[1] + t] } else { [i[0], i[3] - t, i[2], i[3]] } } else { [i[2] - t, i[1], i[2], i[3]] };
        self.bed(q, z + 0.05, 0.5, 0.9, trees);
        let l = lx.max(ly);
        let k = (l / 7.0) as usize;
        for j in 0..k { let a = l * (j as f64 + 0.5) / k as f64; if along_x { if ly - t > 1.6 { self.lounge(r[0] + a, if south { r[3] - 0.7 } else { r[1] + 0.7 }, z + 0.05) } } else if lx - t > 2.6 { self.lounge(r[0] + 1.4, r[1] + a, z + 0.05) } }
    }
    /// the free roof goes to the game when it is big enough; else it is ours
    fn free(&mut self, r: R4, z: f64) -> bool {
        if wide(r).min(deep(r)) >= 9.0 { self.info.trays.push(Tray { x0: r[0], y0: r[1], x1: r[2], y1: r[3], z }); return true }
        self.terrace(r, z, true, 4.2);
        false
    }

    // ------------------------------------------------------------------------------------------------- the shapes
    /// Shape 1: out to the south as far as a fold, and back. Above the roof the north wall folds once more, over a
    /// penthouse, and comes down as a sloping roof.
    fn fold(&mut self) {
        let l = self.lot;
        let lean = cl(self.h * 0.066, 1.8, deep(l) * 0.2);
        let r = [l[0], l[1] + lean, l[2], l[3]];
        let sh = cl(deep(r) * 0.14, 2.0, 4.6);
        let cu = if deep(r) > wide(r) * 1.4 { 1 } else { 0 };
        let zf = (self.fh as f64 + ((self.n as f64 * (0.4 + 0.05 * self.seed) - self.fh as f64) / self.cf).round().max(1.0) * self.cf) * FL;
        let (h, u) = (self.h, [r[0], r[1] + sh, r[2], r[3]]);
        let bow = [[self.hb, 0.0], [zf, -lean], [h, -0.12 * lean]];
        let from = self.m.pts.len();
        let low = self.body(r, self.hb, zf, cu, 1, true, 0.3, |k, _| zf + if k == 0 { PAR } else { 0.0 });
        self.walls(&low);
        self.foot(&low);
        let high = self.body(u, zf, h, cu, -1, false, REC, |k, _| h + if k == 0 { PAR } else { 0.0 });
        self.walls(&high);
        // the shoulder
        self.flat("Roof", [r[0], r[1], r[2], u[1] + 0.6], zf);
        self.rims(&low);
        self.parapet([r[0], r[1] + 0.01, r[2], u[1]], zf, PAR, [false, true, false, true]);
        self.terrace([r[0] + 0.36, r[1] + 0.42, r[2] - 0.36, u[1]], zf, true, 4.4);
        // the penthouse
        let pd = cl(deep(u) * 0.34, 3.0, 9.0);
        let p = [u[0], u[3] - pd, u[2], u[3]];
        let (a, b) = (3.3, 3.3 + pd * 0.62);
        let slope = Plane { c: h + a - p[1] * (b - a) / pd, gx: 0.0, gy: (b - a) / pd };
        self.flat("Roof", [u[0], u[1], u[2], p[1] + 0.3], h);
        self.rims(&high);
        self.parapet([u[0], u[1] + 0.01, u[2], p[1]], h, PAR, [false, true, false, true]);
        let mut pent = self.body(p, h, h + a, cu, 1, false, REC, |_, q| slope.z(q[0], q[1]));
        for k in 1..4 { if k % 2 == cu { let w = pent.sides[k].clone(); let top = w.hi.iter().fold(0.0f64, |a, z| a.max(*z)); self.metal(&w, "Wall", 0, w.us.len() - 1, 0.0, h, top) } else { pent.z1 = h + 2.0 * FL; self.end(&pent, k) } }
        let s = pent.sides[0].e;
        self.sq(&s, if self.m.l == 2 { "End~" } else { "Glass" }, 0.0, s.l, -0.5, h, h + a);
        self.bar(&s, "Wall", 0.0, 0.5, -0.5, 0.0, h, h + a, "bkt");
        self.bar(&s, "Wall", s.l - 0.5, s.l, -0.5, 0.0, h, h + a, "bkt");
        self.sq(&s, "Wall", 0.0, s.l, 0.0, h + a - 0.55, h + a);
        if self.m.near() { let n = ro(s.l / 2.0).max(2); for i in 1..n { let x = s.l * i as f64 / n as f64; self.bar(&s, "Dark", x - 0.06, x + 0.06, -0.5, -0.35, h, h + a - 0.3, "bkt") } }
        // its roof, open over the plant
        let m = (pd * 0.2).max(0.7);
        let e = if self.seed < 0.5 { [0.14, 0.36] } else { [0.36, 0.14] };
        let hole = [p[0] + wide(p) * e[0], p[1] + m * 1.3, p[2] - wide(p) * e[1], p[3] - m];
        if deep(hole) > 1.6 { self.pierced(&slope, "WallB", p, &[hole]); self.seams(&slope, p, &[hole], 1.6); self.pit(&slope, hole) } else { self.sheet("WallB", &slope, p); self.seams(&slope, p, &[], 1.6) }
        self.bend(from, 1, &bow);
        let t = aside(&bow, h);
        let q = [u[0] + 0.45, u[1] + 0.5, u[2] - 0.45, p[1] - 0.05];
        if wide(q).min(deep(q)) >= 9.0 { self.free([q[0], q[1] + t, q[2], q[3] + t], h) } else { let from = self.m.pts.len(); self.free(q, h); self.bend(from, 1, &bow); false };
        self.area += (zf / FL - self.fh as f64) * wide(r) * deep(r) + (h - zf) / FL * wide(u) * deep(u);
        self.feet.push((low, l));
    }
    /// a sloping roof with holes: sheets between all lines the holes lie on
    fn pierced(&mut self, p: &Plane, mat: &str, r: R4, holes: &[R4]) {
        let mut ys = vec![r[1], r[3]];
        for h in holes { ys.push(h[1]); ys.push(h[3]) }
        ys.sort_by(f64::total_cmp);
        ys.dedup_by(|a, b| (*a - *b).abs() < 1e-6);
        for y in ys.windows(2) {
            let mut row: Vec<&R4> = holes.iter().filter(|h| h[1] < y[0] + 1e-6 && h[3] > y[1] - 1e-6).collect();
            row.sort_by(|a, b| a[0].total_cmp(&b[0]));
            let mut x = r[0];
            for h in row { if h[0] > x + 1e-6 { self.sheet(mat, p, [x, y[0], h[0], y[1]]) } x = h[2] }
            if x < r[2] - 1e-6 { self.sheet(mat, p, [x, y[0], r[2], y[1]]) }
        }
    }
    /// Shape 2: two slim bodies that lean away from each other, a garden between them, a bridge with a pool.
    fn pair(&mut self) {
        let l = self.lot;
        let ax = if wide(l) > deep(l) * 1.12 { 0 } else { 1 }; // they part along x or y
        let (lg, across) = if ax == 1 { (deep(l), wide(l)) } else { (wide(l), deep(l)) };
        let slot = lg < 21.0; // on a narrow lot the two touch behind a deep slot
        let (lean, gap) = if slot { (lg * 0.05, 1.9) } else { (cl(self.h * 0.045, 0.6, 0.11 * lg), cl(lg * 0.17, 2.6, 12.0)) };
        let bd = (lg - gap - 2.0 * lean) / 2.0;
        let c = |a: f64, b: f64| if ax == 1 { [l[0], l[1] + a, l[2], l[1] + b] } else { [l[0] + a, l[1], l[0] + b, l[3]] };
        let nl = (self.fh as f64 + ((self.n as f64 * (0.76 + 0.08 * self.seed) - self.fh as f64) / self.cf).round().max(2.0) * self.cf).min(self.n as f64);
        // the nearer one is the lower: the south one, or the east one
        let one = c(lean, lean + bd);
        let two = c(lg - lean - bd, lg - lean);
        let cu = 1 - ax;
        let (h1, h2) = if ax == 1 { (nl * FL, self.h) } else { (self.h, nl * FL) };
        let lift = cl(self.h * 0.035, 2.6, 5.5);
        let mut spots = vec![];
        for (i, (r, h)) in [(one, h1), (two, h2)].into_iter().enumerate() {
            let out = if i == 0 { -1.0 } else { 1.0 };
            let bow = [[self.hb, 0.0], [self.h, out * lean]];
            let from = self.m.pts.len();
            // both roofs rise away from the player, one behind the other, and open their gardens to the sun
            let mut b = self.body(r, self.hb, h, cu, if i == 0 { -1 } else { 1 }, true, if i == 0 { 0.35 } else { REC }, |_, p| {
                let t = ((p[ax] - r[ax]) / bd).clamp(0.0, 1.0);
                h + PAR + lift * if ax == 1 { t } else { 1.0 - t }
            });
            b.inner = match (ax, i) { (1, 0) => 2, (1, _) => 0, (_, 0) => 1, _ => 3 };
            self.walls(&b);
            self.foot(&b);
            self.flat("Roof", r, h);
            self.rims(&b);
            let q = inset(r, 0.5);
            let t = aside(&bow, h);
            if wide(q).min(deep(q)) < 9.0 { self.high_deck(q, h, ax, ax == 1) }
            self.bend(from, ax, &bow);
            if wide(q).min(deep(q)) >= 9.0 { let mut q = q; q[ax] += t; q[ax + 2] += t; spots.push((h, q)) }
            self.area += (h / FL - self.fh as f64) * wide(r) * deep(r);
            self.feet.push((b, if i == 0 { c(0.0, lean + bd) } else { c(lg - lean - bd, lg) }));
        }
        spots.sort_by(|a, b| b.0.total_cmp(&a.0));
        for (h, q) in spots { self.free(q, h); }
        self.between(ax, slot, across, [lean, bd, lg], nl);
    }
    /// The roof of a slim body: a long garden toward its high wall, a deck, the plant behind a screen at the far end.
    fn high_deck(&mut self, r: R4, z: f64, ax: usize, near: bool) {
        let k = |a: f64, b: f64, c: f64, d: f64| if ax == 1 { [r[0] + a, r[1] + c, r[0] + b, r[1] + d] } else { [r[0] + c, r[1] + a, r[0] + d, r[1] + b] }; // along the body, across it
        let (l, t) = if ax == 1 { (wide(r), deep(r)) } else { (deep(r), wide(r)) };
        self.flat("Wood", r, z + 0.05);
        let p = (l * 0.3).min(8.0);
        let s = k(0.2, p, 0.25, t - 0.25);
        for w in sides(s) { self.bar(&w, "WallB", 0.0, w.l, -0.12, 0.0, z, z + 2.6, "b"); }
        self.coolers(inset(s, 0.3), z + 0.06, 1.9);
        let b = (t * 0.34).min(2.4);
        let (c, d) = if near { (t - b - 0.15, t - 0.15) } else { (0.15, b + 0.15) };
        self.bed(k(p + 0.8, l - 0.3, c, d), z + 0.05, 0.5, 0.9, 3.8);
        let y = if near { t * 0.3 } else { t * 0.7 };
        if t > 4.5 { for q in [0.3, 0.7] { let a = k(p + (l - p) * q, 0.0, y, 0.0); self.lounge(a[0], a[1], z + 0.05) } }
    }
    /// Shape 3: a straight body, its top one great slope from the north west corner down to the south east.
    fn slant(&mut self) {
        let r = self.lot;
        let (lx, ly) = (wide(r), deep(r));
        let cu = if ly > lx * 1.6 { 1 } else { 0 };
        let rise = cl(self.h * 0.36, 6.0, lx.hypot(ly) * 0.62 + 6.0).min(self.h - self.hc - 3.0 * FL);
        let (gx, gy) = (-rise / 2.0 / lx, rise / 2.0 / ly);
        let top = Plane { c: self.h - gx * r[0] - gy * r[3], gx, gy };
        let b = self.body(r, self.hb, self.h, cu, -1, true, REC, |_, p| top.z(p[0], p[1]));
        self.walls(&b);
        self.foot(&b);
        // long terraces in the slope, row over row, that step down it a floor at a time; the metal between them is one
        // broad weave, whose cross pieces drift from row to row as the windows do
        let (mx, my) = (cl(lx * 0.06, 1.0, 2.4), cl(ly * 0.05, 1.0, 2.4));
        let nr = ro((ly - 2.0 * my) / cl(6.0 + ly * 0.05, 6.4, 9.0)).max(2);
        let py = (ly - 2.0 * my) / nr as f64;
        let rib = cl(py * 0.27, 1.3, 2.2);
        let (x0, x1) = (r[0] + mx, r[2] - mx);
        let span = (x1 - x0).min(cl(lx * 0.6, 10.0, 24.0)); // from cross piece to cross piece
        let step = cl(3.1 / -gx, 3.0, 5.2); // a terrace falls by about a floor to the next
        let plant = self.n > 14;
        let mut holes: Vec<R4> = vec![];
        let mut pits: Vec<(R4, bool)> = vec![];
        for j in 0..nr {
            let (y0, y1) = (r[1] + my + py * j as f64 + rib / 2.0, r[1] + my + py * (j + 1) as f64 - rib / 2.0);
            let mut cross: Vec<f64> = vec![x0 - rib / 2.0];
            let mut x = x0 + span * (0.3 + 0.36 * j as f64 + self.seed).rem_euclid(1.0);
            while x < x1 { if x - x0 > 4.6 && x1 - x > 4.6 { cross.push(x) } x += span }
            let top_row = j == nr - 1 && plant;
            if top_row { let a = x0 + cl(lx * 0.2, 3.6, 9.0); cross.retain(|x| *x < x0 || *x > a + 3.6); if x1 - a > 3.6 { cross.insert(1, a) } } // the plant has the highest corner
            cross.push(x1 + rib / 2.0);
            for (i, c) in cross.windows(2).enumerate() {
                let h = [c[0] + rib / 2.0, y0, c[1] - rib / 2.0, y1];
                holes.push(h);
                pits.push((h, top_row && i == 0));
            }
        }
        self.pierced(&top, "Wall", r, &holes);
        self.seams(&top, r, &holes, 1.75);
        for (p, plant) in &pits { if *plant { self.pit(&top, *p) } else { self.cascade(&top, *p, step) } }
        self.area += lx * ly * (self.h - rise / 2.0 - self.hb) / FL;
        self.feet.push((b, r));
    }

    /// What joins the two bodies: a bridge three floors high with a pool on it and a garden under it; or, where they all
    /// but touch, a glass link deep in the slot.
    fn between(&mut self, ax: usize, slot: bool, across: f64, [lean, bd, lg]: V3, nl: f64) {
        let l = self.lot;
        // a along the axis on which the bodies part, c across it
        let k = |a0: f64, a1: f64, c0: f64, c1: f64| if ax == 1 { [l[0] + c0, l[1] + a0, l[0] + c1, l[1] + a1] } else { [l[0] + a0, l[1] + c0, l[0] + a1, l[1] + c1] };
        let bow = [[self.hb, 0.0], [self.h, lean]];
        let face = move |z: f64| lean + bd - aside(&bow, z);
        let far = self.m.l == 2;
        if slot {
            let z = (nl - 1.0) * FL;
            let e = cl(across * 0.13, 1.4, 2.6);
            let r = k(face(z) - 0.02, lg - face(z) + 0.02, e, across - e);
            for q in [1 - ax, 3 - ax] {
                let q = if ax == 1 { q + 1 } else { q - 1 };
                let s = sides(r)[q];
                self.sq(&s, if far { "End~" } else { "Glass" }, 0.0, s.l, 0.0, PZ, z + 0.9);
                if !far { for f in 1..=(nl as i64 - 1) { let z = f as f64 * FL; self.bar(&s, "Edge", 0.0, s.l, 0.0, 0.25, z - 0.2, z + 0.2, "klr") } }
            }
            self.flat("Roof", r, z + 0.9);
            self.bed(inset(r, 0.25), z + 0.9, 0.4, 1.0, 0.0);
            return;
        }
        let f0 = self.fh + ((nl - self.fh as f64) * 0.46).round() as i64;
        let nf = if nl - (self.fh as f64) < 9.0 { 2 } else { 3 };
        let (z0, z1) = (f0 as f64 * FL, (f0 + nf) as f64 * FL);
        let bw = cl(across * 0.5, 5.0, 15.0);
        let e = cl(across * 0.1, 1.2, 4.0);
        let (c0, c1) = if ax == 1 { (across - e - bw, across - e) } else { (e, e + bw) };
        let r = k(face(z1 + PAR) - 0.02, lg - face(z1 + PAR) + 0.02, c0, c1);
        self.under("Wood", r, z0);
        for q in if ax == 1 { [1, 3] } else { [0, 2] } {
            let s = sides(r)[q];
            self.sq(&s, if far { "End~" } else { "Glass" }, 0.0, s.l, -0.4, z0, z1);
            self.bar(&s, "Wall", 0.0, s.l, -0.4, 0.0, z0, z0 + 0.8, "klr");
            self.bar(&s, "Wall", 0.0, s.l, -0.4, 0.0, z1 - 0.35, z1 + PAR, "lr");
            for f in 1..nf { let z = z0 + f as f64 * FL; if far { self.sq(&s, "Edge", 0.0, s.l, -0.1, z - 0.27, z + 0.27) } else { self.bar(&s, "Edge", 0.0, s.l, -0.4, -0.06, z - 0.27, z + 0.27, "klr") } }
            if self.m.near() { let n = ro(s.l / 2.0).max(2); for i in 1..n { let u = s.l * i as f64 / n as f64; self.bar(&s, "Dark", u - 0.05, u + 0.05, -0.4, -0.27, z0 + 0.8, z1 - 0.35, "bkt") } }
        }
        self.area += bw * (lg - 2.0 * face(z0)) * nf as f64;
        // the pool, along the outer side; a deck and a hedge
        self.flat("Wood", r, z1 + 0.04);
        let open = [face(z1) + 0.2, lg - face(z1) - 0.2]; // clear of the walls it runs into
        let (p, h) = if ax == 1 { (k(open[0] + 0.7, open[1] - 0.7, c1 - 0.8 - bw * 0.38, c1 - 0.8), k(open[0], open[1], c0 + 0.55, c0 + 0.55 + (bw * 0.18).min(1.6))) } else { (k(open[0] + 0.7, open[1] - 0.7, c0 + 0.8, c0 + 0.8 + bw * 0.38), k(open[0], open[1], c1 - 0.55 - (bw * 0.18).min(1.6), c1 - 0.55)) };
        self.m.bx("Edge", p[0], p[1], z1, p[2], p[3], z1 + 0.34, "bt");
        let i = inset(p, 0.32);
        self.flat("Water", i, z1 + 0.3);
        for (a, s) in [(p, 0), (p, 1), (p, 2), (p, 3)] { let e = sides(a)[s]; self.m.quad("Edge", on(&e, 0.0, 0.0, z1 + 0.34), on(&e, e.l, 0.0, z1 + 0.34), on(&e, e.l - 0.32, -0.32, z1 + 0.34), on(&e, 0.32, -0.32, z1 + 0.34)); }
        self.bed(h, z1 + 0.04, 0.5, 0.9, 0.0);
        let mid = if ax == 1 { [0.0, (h[2] + p[0]) / 2.0] } else { [0.0, (p[3] + h[1]) / 2.0] }[1];
        for t in [0.3, 0.7] { let a = open[0] + (open[1] - open[0]) * t; if ax == 1 { self.lounge(mid, l[1] + a, z1 + 0.04) } else { self.lounge(l[0] + a, mid, z1 + 0.04) } }
        // the garden passage on the ground: a path in the middle, or beside one bed where it is narrow
        let g = [lean + bd, lg - lean - bd];
        let wd = g[1] - g[0];
        let beds: Vec<V2> = if wd > 5.0 { let b = (wd - 2.4) / 2.0 - 0.3; vec![[g[0] + 0.3, g[0] + 0.3 + b], [g[1] - 0.3 - b, g[1] - 0.3]] } else { vec![[g[0] + 0.2, g[0] + 0.2 + (wd - 1.8).max(0.6)]] };
        for q in &beds {
            let n = ro(across / 9.0).max(1);
            let w = (across - 1.6) / n as f64;
            for i in 0..n { let a = 0.8 + w * i as f64; self.bed(k(q[0], q[1], a + 0.5, a + w - 0.5), PZ, 0.45, 0.85, 4.4) }
        }
        let m = (g[0] + g[1]) / 2.0;
        if beds.len() > 1 { for t in [0.02, 0.5, 0.98] { let a = k(m + 0.95, 0.0, across * t, 0.0); self.lamp(a[0], a[1], PZ) } }
    }

    // ------------------------------------------------------------------------------------------------- the ground
    /// A doorway of metal and wood in wall s at u, its face o in front of the wall; `main` has a canopy with a name board.
    fn door(&mut self, s: &Edge, u: f64, o: f64, main: bool) {
        let (w, h) = if main { (1.7, 3.1) } else { (1.1, 2.75) };
        let p = on(s, u, o + 0.2, 0.0);
        self.info.doors.push([p[0], p[1]]);
        if self.m.l < 2 {
            for q in [-1.0, 1.0] { let c = u + q * (w + 0.12); self.bar(s, "Wood", c - 0.17, c + 0.17, o - 0.05, o + 0.42, PZ, PZ + h, "bk") }
            self.bar(s, "Wood", u - w - 0.29, u + w + 0.29, o - 0.05, o + 0.42, PZ + h, PZ + h + 0.3, "k");
            self.sq(s, "Lit", u - w, u + w, o + 0.08, PZ, PZ + h);
        }
        if self.m.near() {
            let n = if main { 4 } else { 2 };
            for i in 0..=n { let c = u - w + 2.0 * w * i as f64 / n as f64; self.bar(s, "Dark", c - 0.055, c + 0.055, o + 0.08, o + 0.17, PZ, PZ + 2.45, "bk") }
            self.bar(s, "Dark", u - w, u + w, o + 0.08, o + 0.17, PZ + 2.4, PZ + 2.52, "k");
            self.bar(s, "Dark", u - w, u + w, o + 0.08, o + 0.15, PZ, PZ + 0.22, "bk");
            for i in (1..n).step_by(2) { let c = u - w + 2.0 * w * i as f64 / n as f64; for t in [-0.17, 0.17] { self.bar(s, "Edge", c + t - 0.025, c + t + 0.025, o + 0.17, o + 0.25, PZ + 0.85, PZ + 1.55, "") } }
        }
        if main {
            let (z, e) = (PZ + h + 0.3, w + 0.75);
            self.bar(s, "WallB", u - e, u + e, o - 0.05, o + 2.0, z, z + 0.22, "k");
            if self.m.near() { self.bar(s, "Lamp", u - 0.9, u + 0.9, o + 0.9, o + 1.1, z - 0.04, z, "t") }
            self.board(s, u, o + 1.95, z + 0.22, 2.0 * w, 0.7);
        }
    }
    fn board(&mut self, s: &Edge, u: f64, o: f64, z: f64, w: f64, h: f64) {
        if self.m.near() { self.bar(s, "Accent", u - w / 2.0, u + w / 2.0, o - 0.14, o, z, z + h, "") } else { self.sq(s, "Accent", u - w / 2.0, u + w / 2.0, o, z, z + h) }
        let p = on(s, u, o, z + h / 2.0);
        self.info.boards.push(Board { x: p[0], y: p[1], z: p[2], face: s.o[1].atan2(s.o[0]), w, h });
    }
    /// how far the hall's glass stands behind the metal
    fn back(&self, b: &Body) -> f64 { cl(wide(b.r).min(deep(b.r)) * 0.085, 0.9, 2.3) }
    /// The hall under the metal: glass from the paving to the hanging edge, wherever that is; the passage through it.
    fn foot(&mut self, b: &Body) {
        if self.ground == 2 { return }
        let rec = self.back(b);
        let far = self.m.l == 2;
        for (k, w) in b.sides.iter().enumerate() {
            let (s, l) = (w.e, w.e.l);
            let c = |u: f64| u.clamp(rec, l - rec);
            let gap = if self.ground == 3 && k % 2 == b.cu { let p = self.way(l) / 2.0; Some([l / 2.0 - p, l / 2.0 + p]) } else { None };
            let mut us = w.us.clone();
            if let Some(g) = gap { us.extend(g); us.sort_by(f64::total_cmp); us.dedup_by(|a, b| (*a - *b).abs() < 1e-6) }
            let inside = |u: f64| gap.is_some_and(|g| u > g[0] - 0.01 && u < g[1] + 0.01);
            for i in 0..us.len() - 1 {
                let (u, v) = (us[i], us[i + 1]);
                let (a, e) = (w.lo_at(u), w.lo_at(v));
                let foot = if inside((u + v) / 2.0) { self.hb } else { PZ };
                // a few solid bays on the two quiet sides
                let solid = k >= 2 && i % 4 == 1 && foot == PZ;
                let mat = if solid { "Wood" } else if far { "Hall~" } else { "Glass" };
                if c(v) - c(u) > 0.01 { // (cut where the building starts to lean)
                    if foot < self.hb { self.sq(&s, mat, c(u), c(v), -rec, foot, self.hb) }
                    if a.max(e) > self.hb + 0.05 { self.up(&s, mat, &[[c(u), self.hb], [c(v), self.hb], [c(v), e], [c(u), a]], -rec) }
                }
                self.m.quad("Soffit", on(&s, u, 0.0, a), on(&s, c(u), -rec, a), on(&s, c(v), -rec, e), on(&s, v, 0.0, e));
                let q = c(u);
                if u > rec - 0.01 && u < l - rec + 0.01 && self.m.near() { let low = !inside(u) || gap.is_some_and(|g| (u - g[0]).abs() < 0.01 || (u - g[1]).abs() < 0.01); if low { self.bar(&s, "Dark", q - 0.08, q + 0.08, -rec, -rec + 0.2, PZ, self.hb, "bkt") } self.bar(&s, "Dark", q - 0.08, q + 0.08, -rec, -rec + 0.2, self.hb, a, "bkt") }
            }
            // the first floor behind the glass, and a plinth
            let runs = match gap { Some(g) => vec![[rec, g[0]], [g[1], l - rec]], None => vec![[rec, l - rec]] };
            for r in runs {
                self.bar(&s, "Edge", r[0], r[1], -rec, -rec + 0.12, PZ + 3.45, PZ + 3.85, "klr");
                if self.m.near() { self.bar(&s, "Dark", r[0], r[1], -rec, -rec + 0.26, PZ, PZ + 0.3, "bklr") }
                if self.fh > 2 { for f in 2..self.fh { let z = f as f64 * FL; self.bar(&s, "Edge", r[0], r[1], -rec, -rec + 0.12, z - 0.2, z + 0.2, "klr") } }
            }
            if k < 2 && k != b.inner {
                let u = match gap { Some(g) => (g[1] + l - rec) / 2.0, None if k == 0 => (l * 0.66).max(l - rec - 6.0).min(l - rec - 2.2), None => (l * 0.3).max(rec + 1.8) };
                let room = match gap { Some(g) => l - rec - g[1], None => l - 2.0 * rec };
                self.door(&s, u, -rec, k == (b.inner == 0) as usize && room > 5.4);
            }
            if gap.is_some() && k < 2 { let g = gap.unwrap(); self.passage(b, k, g, rec) }
        }
    }
    /// The porch through the building: wooden walls and soffit, trees in long beds, benches, lamps.
    fn passage(&mut self, b: &Body, k: usize, g: V2, rec: f64) {
        let s = b.sides[k].e;
        let d = if k == 0 { deep(b.r) } else { wide(b.r) };
        let (z, w) = (self.hb, g[1] - g[0]);
        self.under("Soffit", patch(&s, g[0] - 0.25, g[1] + 0.25, -rec, rec - d), z);
        let e = [Edge { a: { let p = on(&s, g[0], -rec, 0.0); [p[0], p[1]] }, d: [-s.o[0], -s.o[1]], o: s.d, l: d - 2.0 * rec }, Edge { a: { let p = on(&s, g[1], rec - d, 0.0); [p[0], p[1]] }, d: s.o, o: [-s.d[0], -s.d[1]], l: d - 2.0 * rec }];
        for e in &e {
            if self.m.l == 2 { self.sq(e, "Wood", 0.0, e.l, 0.0, PZ, z); continue }
            let n = (ro(e.l / 2.6) | 1).max(3);
            let q = e.l / n as f64;
            for i in 0..n {
                let (a, c) = (q * i as f64, q * (i + 1) as f64);
                if i % 2 == 0 { self.bar(e, "Wood", a, c, -0.2, 0.0, PZ, z, "bkt") } else { self.sq(e, "Glass", a, c, -0.2, PZ, z); self.bar(e, "Dark", a, c, -0.2, -0.05, PZ + 2.9, PZ + 3.1, "klr") }
            }
        }
        if self.m.l == 2 { return }
        // light in the soffit, beds on one side or both, benches between
        let (l0, l1) = (rec + 0.6, d - rec - 0.6);
        for t in [0.3, 0.7] { let q = patch(&s, g[0] + w * t - 0.12, g[0] + w * t + 0.12, -l0, -l1); self.under("Lamp", q, z - 0.03) }
        let bw = (w * 0.24).clamp(1.0, 2.0);
        let n = ro((l1 - l0) / 7.5).max(1);
        let q = (l1 - l0) / n as f64;
        for i in 0..n {
            let a = l0 + q * i as f64;
            let near_left = w > 6.5 || i % 2 == 0;
            if near_left { self.bed(patch(&s, g[0] + 0.25, g[0] + 0.25 + bw, -a - 0.4, -a - q + 1.2), PZ, 0.45, 0.8, 4.0) }
            if w > 6.5 || i % 2 == 1 { self.bed(patch(&s, g[1] - 0.25 - bw, g[1] - 0.25, -a - 0.4, -a - q + 1.2), PZ, 0.45, 0.8, 4.0) }
            let p = on(&s, g[0] + 0.55 + bw + 0.1, -a - q / 2.0, 0.0);
            if near_left { self.bench(p[0], p[1], PZ, 2.0, s.d[1].abs() > 0.5) }
        }
    }
    /// What lies open between the building and its lot line: beds with trees along the street, a way in, benches, lamps.
    fn plaza(&mut self, b: &Body, plot: R4) {
        let rec = self.back(b);
        for (k, t) in [b.r[1] - plot[1], plot[2] - b.r[2], plot[3] - b.r[3], b.r[0] - plot[0]].into_iter().enumerate() {
            if t < 1.2 { continue }
            let s = sides(plot)[k];
            let l = s.l;
            // the way in: in front of the door, or as wide as the passage
            let gap = if self.ground == 3 { let p = self.way(l) / 2.0 + 0.2; [l / 2.0 - p, l / 2.0 + p] } else if k == 0 { let u = (l * 0.66).max(l - rec - 6.0).min(l - rec - 2.2); [u - 2.8, u + 2.8] } else { [l * 0.62, l * 0.62 + 2.6] };
            let bd = if t > 4.5 { cl(t * 0.36, 1.6, 3.2) } else { (t * 0.5).min(1.7) };
            let o = 0.55;
            for r in [[0.6, gap[0]], [gap[1], l - 0.6]] {
                let w = r[1] - r[0];
                if w < 1.3 { continue }
                let trees = if bd > 1.3 && w > 2.4 { 5.0 } else { 0.0 };
                self.bed(patch(&s, r[0], r[1], -o, -o - bd), PZ, 0.45, 0.8, trees);
                if w > 3.6 && t - bd > 1.8 { let p = on(&s, (r[0] + r[1]) / 2.0, -o - bd - 0.45, 0.0); self.bench(p[0], p[1], PZ, 2.4, k % 2 == 0) }
            }
            // a second, long bed under the overhang of a big tower
            if t > 7.0 && gap[0] > 7.0 { let a = -o - bd - 2.6; self.bed(patch(&s, 1.2, gap[0] - 1.2, a, a - (t + a - 1.0).min(2.6)), PZ, 0.45, 0.7, 0.0) }
            for u in [gap[0] + 0.35, gap[1] - 0.35] { let p = on(&s, u, -o, 0.0); self.lamp(p[0], p[1], PZ) }
        }
    }
    /// Shops in deep metal frames up to the lot line; what of their roof the tower leaves is a garden.
    fn podium(&mut self, b: &Body, p: R4) {
        let (hs, far) = (self.hb, self.m.l == 2);
        const DEEP: f64 = 0.95;
        let gap = |k: usize| (match k { 0 => b.r[1] - p[1], 1 => p[2] - b.r[2], 2 => p[3] - b.r[3], _ => b.r[0] - p[0] }) > 0.5;
        for (k, s) in sides(p).into_iter().enumerate() {
            let n = ro(s.l / 5.4).max(2);
            let q = s.l / n as f64;
            let street = k < 2 && k != b.inner;
            // the metal: a pier at every line (the next wall has the last), a beam over all
            for i in 0..n { let u = q * i as f64; self.bar(&s, "Wall", if i == 0 { 0.0 } else { u - 0.32 }, if i == 0 { DEEP } else { u + 0.32 }, -DEEP, 0.0, PZ, hs - 0.95, "bt") }
            self.bar(&s, "Wall", 0.0, s.l, -DEEP, 0.0, hs - 0.95, hs, "klr");
            if far { self.sq(&s, if street { "Shop~" } else { "Skin~" }, DEEP, s.l - DEEP, -0.55, PZ, hs - 0.9); }
            for i in 0..n {
                let (a, c) = (q * i as f64 + if i == 0 { DEEP } else { 0.32 }, q * (i + 1) as f64 - if i == n - 1 { DEEP } else { 0.32 });
                let m = (a + c) / 2.0;
                let mut dice = Dice::at(m, k as f64, p[0]);
                let (t, side) = (dice.random(), dice.random() < 0.5);
                let main = k == (b.inner == 0) as usize && i == n / 2;
                if !far {
                    self.sq(&s, "Glass", a, c, -DEEP, PZ, hs - 0.95);
                    self.bar(&s, "WallB", a, c, -DEEP, -0.4, 3.62, 4.62, "klr"); // the beam the board hangs on
                    for f in 2..self.fh { let z = f as f64 * FL; self.bar(&s, "Edge", a, c, -DEEP, -0.5, z - 0.22, z + 0.22, "klr") }
                    if self.m.near() { let v = ro((c - a) / 1.5).max(2); for j in 1..v { let u = a + (c - a) * j as f64 / v as f64; self.bar(&s, "Dark", u - 0.05, u + 0.05, -DEEP, -DEEP + 0.14, 4.62, hs - 0.95, "bkt") } }
                }
                if main { self.door(&s, m, -DEEP + 0.05, true); continue }
                if !street {
                    // the quiet sides: slatted metal over a base
                    if !far { self.bar(&s, "Dark", a, c, -DEEP, -DEEP + 0.25, PZ, PZ + 0.5, "bklr"); if t < 0.5 { self.bar(&s, "WallB", a, c, -DEEP, -0.5, PZ, 3.62, "bktlr"); if self.m.near() { for j in 0..5 { let z = 0.75 + j as f64 * 0.55; self.bar(&s, "Dark", a, c, -0.5, -0.44, z, z + 0.14, "klr") } } } }
                    continue;
                }
                if c - a > 2.4 { self.board(&s, m, -0.22, 3.76, (c - a) - 0.5, 0.72) }
                if far { continue }
                self.bar(&s, "Dark", a, c, -DEEP, -DEEP + 0.2, PZ, PZ + 0.5, "bklr");
                let u = if side { a + 0.95 } else { c - 0.95 };
                self.shop_door(&s, u, -DEEP);
                if self.m.near() { let r = if side { [a + 1.9, c] } else { [a, c - 1.9] }; let v = ro((r[1] - r[0]) / 1.5).max(1); for j in 1..v { let u = r[0] + (r[1] - r[0]) * j as f64 / v as f64; self.bar(&s, "Dark", u - 0.04, u + 0.04, -DEEP, -DEEP + 0.12, PZ + 0.5, 3.62, "bkt") } }
                if t < 0.62 { // an awning
                    let (o0, o1, z0, z1) = (-0.4, 1.05, 3.6, 2.95);
                    let mat = if t < 0.36 { "Awn" } else { "Awn2" };
                    let v = |u: f64, o: f64, z: f64| on(&s, u, o, z);
                    let (a, c) = (a + 0.05, c - 0.05);
                    self.m.quad(mat, v(a, o1, z1), v(c, o1, z1), v(c, o0, z0), v(a, o0, z0));
                    self.m.quad(mat, v(a, o0, z0 - 0.05), v(c, o0, z0 - 0.05), v(c, o1, z1 - 0.05), v(a, o1, z1 - 0.05));
                    self.sq(&s, mat, a, c, o1, z1 - 0.25, z1);
                    self.sq(&flip(&s), mat, s.l - c, s.l - a, -o1 + 0.02, z1 - 0.25, z1);
                    for (u, r) in [(a, false), (c, true)] { let t = [v(u, o0, z0), v(u, o0, z0 - 0.35), v(u, o1, z1 - 0.25), v(u, o1, z1)]; let t: Vec<V3> = if r { t.into_iter().rev().collect() } else { t.to_vec() }; self.m.poly(mat, &t); let t: Vec<V3> = t.into_iter().rev().collect(); self.m.poly(mat, &t) }
                }
            }
        }
        // the roof
        for (k, t) in [b.r[1] - p[1], p[2] - b.r[2], p[3] - b.r[3], b.r[0] - p[0]].into_iter().enumerate() {
            if !gap(k) { continue }
            let r = match k { 0 => [p[0], p[1], p[2], b.r[1]], 1 => [b.r[2], p[1], p[2], p[3]], 2 => [p[0], b.r[3], p[2], p[3]], _ => [p[0], p[1], b.r[0], p[3]] };
            self.flat("Roof", [r[0], r[1], r[2], r[3]], hs);
            self.parapet(r, hs, 0.55, [k != 2, k != 3, k != 0, k != 1]);
            let i = [r[0] + if k == 1 { 0.0 } else { 0.4 }, r[1] + if k == 2 { 0.0 } else { 0.4 }, r[2] - if k == 3 { 0.0 } else { 0.4 }, r[3] - if k == 0 { 0.0 } else { 0.4 }];
            self.flat("Wood", i, hs + 0.05);
            let d = (t * 0.45).min(2.6);
            let q = match k { 0 => [i[0], i[1], i[2], i[1] + d], 1 => [i[2] - d, i[1], i[2], i[3]], 2 => [i[0], i[3] - d, i[2], i[3]], _ => [i[0], i[1], i[0] + d, i[3]] };
            self.bed(q, hs + 0.05, 0.5, 0.9, if t > 2.6 { 5.0 } else { 0.0 });
            if t > 5.0 { // a wide roof has a lawn along the tower, in two pieces, and somewhere to sit
                let (a, c) = (0.62 * t, t - 0.3);
                let s = sides(p)[k];
                for (u, v) in [(1.2, s.l * 0.46), (s.l * 0.54, s.l - 1.2)] { let r = patch(&s, u, v, -a, -c); self.m.bx("Trough", r[0], r[1], hs + 0.04, r[2], r[3], hs + 0.3, "b"); self.flat("Lawn", inset(r, 0.12), hs + 0.33) }
                let w = on(&s, s.l * 0.5, -a - 0.8, 0.0);
                self.lounge(w[0], w[1], hs + 0.05);
            }
        }
    }
    fn shop_door(&mut self, s: &Edge, u: f64, o: f64) {
        let p = on(s, u, o + 0.1, 0.0);
        self.info.doors.push([p[0], p[1]]);
        if self.m.l > 0 { return }
        self.sq(s, "Lit", u - 0.55, u + 0.55, o + 0.24, PZ, PZ + 2.45);
        for q in [-0.62, 0.62] { self.bar(s, "Dark", u + q - 0.09, u + q + 0.09, o, o + 0.34, PZ, PZ + 2.45, "bk") }
        self.bar(s, "Dark", u - 0.71, u + 0.71, o, o + 0.34, PZ + 2.45, PZ + 2.65, "k");
        self.bar(s, "Dark", u - 0.53, u + 0.53, o + 0.24, o + 0.29, PZ, PZ + 0.25, "bk");
        self.bar(s, "Edge", u + 0.32, u + 0.38, o + 0.24, o + 0.33, PZ + 0.85, PZ + 1.5, "");
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, n) = (lot.w, lot.d, lot.floors as i64);
    m.soft = vec!["Green".into(), "Leaf".into()];
    let (fh, fb) = if n < 20 { (2, 3) } else if n < 36 { (2, 4) } else if n < 60 { (3, 5) } else { (4, 7) };
    let fh = fh + (lot.ground == 2 && n >= 20) as i64; // the shops' frames are taller, or a tower stands on nothing
    let least = w.min(d);
    let mut b = B {
        m, n, shape: lot.shape, ground: lot.ground, h: n as f64 * FL, fh, hb: fh as f64 * FL, hc: (fb + 1) as f64 * FL,
        q: 1.62 + cl((least - 22.0) * 0.026, -0.17, 0.95), cf: if n < 24 { 1.0 } else if n < 50 { 2.0 } else { 3.0 },
        lot: [-w / 2.0 + 0.35, -d / 2.0 + 0.35, w / 2.0 - 0.35, d / 2.0 - 0.35], seed: Dice::at(w, d, n as f64).random(), area: 0.0, info: Info::default(), feet: vec![],
    };
    b.m.bx("Pave", -w / 2.0 + 0.02, -d / 2.0 + 0.02, 0.0, w / 2.0 - 0.02, d / 2.0 - 0.02, PZ, "b");
    match b.shape { 1 => b.fold(), 2 => b.pair(), _ => b.slant() }
    for (f, plot) in b.feet.clone() { if b.ground == 2 { b.podium(&f, plot) } else { b.plaza(&f, plot) } }
    b.info.area = b.area + b.feet.iter().map(|f| if lot.ground == 2 { wide(f.1) * deep(f.1) } else { (wide(f.0.r) - 3.0) * (deep(f.0.r) - 3.0) }).sum::<f64>() * fh as f64;
    b.info.pave = PZ;
    b.info
}
