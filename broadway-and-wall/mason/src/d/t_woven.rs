//! GATHERED COLUMNS, after 175 Park Avenue (New York, SOM). Pale columns spring from cast feet as fans, run up plain, lean
//! in at two planted waists, then cross like a basket round a sky garden with a pavilion.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Info, Lot};
use std::f64::consts::PI;

/// `MASON_GOLD=1 cargo build` draws the Blender script face for face at the near level, for golden.py to compare. The
/// game's build leaves out what nobody can see and has rules for sizes the script was not made for.
const GOLD: bool = option_env!("MASON_GOLD").is_some();
const FL: f64 = 3.55;
/// the platform the tower stands on
const PF: f64 = 0.45;
/// bays each crown column moves sideways on its way up, and how
const MM: f64 = 2.0;
const EX: f64 = 1.12;
/// how far round its quarter circle the crown bends: the sine at its top
const BEND: f64 = 0.93;
const UP: V3 = [0.0, 0.0, 1.0];

/// Python's round() to an even count, 4 at least: every front stays symmetrical
fn ev(v: f64) -> usize { (2.0 * round_even(v / 2.0)).max(4.0) as usize }
fn xy(p: V3) -> V2 { [p[0], p[1]] }
fn dist(a: V2, b: V2) -> f64 { (b[0] - a[0]).hypot(b[1] - a[1]) }

/// The plan: eight sides with cut corners, divided into bays. A place on it is q (bays from the south west, counter
/// clockwise) and s (metres inside the lot line).
#[derive(Clone, Copy)]
struct Plan { w: f64, d: f64, k: f64, e: f64, ch: f64, bays: [usize; 8], fold: [usize; 8], nc: usize, s2: f64, depth: f64 }
impl Plan {
    fn corners(&self, s: f64) -> [V2; 8] {
        let (x, y) = (self.w / 2.0 - s - self.e, self.d / 2.0 - s - self.e);
        let c = self.ch * (1.0 - 0.06 * s.max(0.0)).max(0.58);
        [[-x + c, -y], [x - c, -y], [x, -y + c], [x, y - c], [x - c, y], [-x + c, y], [-x, y - c], [-x, -y + c]]
    }
    /// the point there and the way the wall looks; at a corner, between its two walls
    fn at(&self, q: f64, s: f64) -> (V2, V2) {
        let n = self.nc as f64;
        let (mut q, mut i) = (q.rem_euclid(n), 0);
        if q > n - 1e-7 { q = 0.0 }
        while i < 7 && q >= self.bays[i] as f64 - 1e-7 { q -= self.bays[i] as f64; i += 1 }
        let (r, t) = (self.corners(s), q.max(0.0) / self.bays[i] as f64);
        let out = |a: V2, b: V2| { let l = dist(a, b); [(b[1] - a[1]) / l, -(b[0] - a[0]) / l] };
        let (a, b) = (r[i], r[(i + 1) % 8]);
        let mut o = out(a, b);
        if t < 1e-6 {
            let o2 = out(r[(i + 7) % 8], a);
            let k = (o[0] + o2[0]).hypot(o[1] + o2[1]);
            o = [(o[0] + o2[0]) / k, (o[1] + o2[1]) / k];
        }
        (lerp2(a, b, t), o)
    }
    /// the length of a bay at q
    fn bay(&self, q: f64, s: f64) -> f64 { (dist(self.at(q - 1e-3, s).0, self.at(q + 1e-3, s).0) / 2e-3).max(1.0) }
    /// how far in the lift core stands behind the hall
    fn core(&self) -> f64 { let hs = 3.5 * self.k; hs + 3.4f64.min((if GOLD { self.w } else { self.w.min(self.d) } / 2.0 - hs) * 0.42) }
    fn area(&self, s: f64) -> f64 { let r = self.corners(s); (0..8).map(|i| { let j = (i + 1) % 8; r[i][0] * r[j][1] - r[j][0] * r[i][1] }).sum::<f64>() * 0.5 }
    /// how far inside the lot line the crown is at t (0 its foot, 1 its top)
    fn cin(&self, t: f64) -> f64 { self.s2 + self.depth * (1.0 - (1.0 - (t.max(0.0) * BEND).powi(2)).max(0.0).sqrt()) }
    /// bays from q to the next corner of the plan
    fn to_fold(&self, q: f64) -> f64 { let n = self.nc as f64; self.fold.iter().map(|f| ((q - *f as f64 + n / 2.0).rem_euclid(n) - n / 2.0).abs()).fold(f64::MAX, f64::min) }
    fn wall(&self, q: f64, s: f64) -> Wall { let (p, o) = self.at(q, s); Wall { p, o, r: [-o[1], o[0]] } }
}
/// n steps from 0 to b along the crown's bend, evenly round its quarter circle: few steps, and it still looks bent
fn bend(i: usize, n: usize, b: f64) -> f64 { (i as f64 / n as f64 * (BEND * b).asin()).sin() / BEND }

/// A place on a wall: x runs along it (left to right seen from outside), y outwards.
#[derive(Clone, Copy)]
struct Wall { p: V2, o: V2, r: V2 }
impl Wall {
    #[allow(clippy::too_many_arguments)]
    fn bx(&self, m: &mut Mesh, mat: &str, x0: f64, x1: f64, y0: f64, y1: f64, z0: f64, z1: f64, skip: &str) {
        let (p, o, r, x, y) = (self.p, self.o, self.r, (x0 + x1) / 2.0, (y0 + y1) / 2.0);
        m.obox(mat, [p[0] + r[0] * x + o[0] * y, p[1] + r[1] * x + o[1] * y, z0], [r[0], r[1], 0.0], [-o[0], -o[1], 0.0], UP, x1 - x0, y1 - y0, z1 - z0, skip)
    }
}
/// What a column is made as. `grow`: how much thicker its foot is. `back`: its back is drawn from there up (0 all, 2 none).
/// `bent`: its steps follow the crown's bend. `whole`: it keeps its cut edges at the middle level (the straight columns make
/// most of a front's colour).
#[derive(Clone, Copy)]
struct Bar { mat: &'static str, w: f64, d: f64, lift: f64, grow: f64, back: f64, inward: bool, bent: bool, whole: bool }
const BAR: Bar = Bar { mat: "Frame", w: 0.5, d: 0.7, lift: 0.0, grow: 0.0, back: 0.0, inward: false, bent: false, whole: false };

struct T<'a> { m: &'a mut Mesh, r: Rand, p: Plan, h: f64 }

impl T<'_> {
    /// Where a column at q needs its back: nowhere, except near the corners, where one looks past the wall's end at it (the
    /// script leaves the straight ones open there, and the sky shows through)
    fn back(&self, q: f64) -> f64 { if !GOLD && self.p.to_fold(q) < 1.01 { 0.0 } else { 2.0 } }
    /// steps along a curve: as the script has them, near (fewer on a tower of many columns), middle, far
    fn steps(&self, script: usize, near: usize, many: usize, mid: usize, far: usize) -> usize { self.m.pick(if GOLD { script } else if self.p.nc > 44 { many } else { near }, mid, far) }
    /// walls (or a floor, or a roof) all the way round, from (inset, height) to (inset, height)
    fn band(&mut self, mat: &str, sa: f64, za: f64, sb: f64, zb: f64, flip: bool) { self.wall(mat, sa, za, sb, zb, flip, [0.0; 2]) }
    #[allow(clippy::too_many_arguments)]
    fn wall(&mut self, mat: &str, sa: f64, za: f64, sb: f64, zb: f64, flip: bool, top: V2) {
        let (a, b) = (self.p.corners(sa), self.p.corners(sb));
        for i in 0..8 {
            let j = (i + 1) % 8;
            let l = dist(a[i], a[j]);
            let (mut p, mut u) = ([at(a[i], za), at(a[j], za), at(b[j], zb), at(b[i], zb)], [[0.0, za], [l, za], [l, zb], [0.0, zb]]);
            if flip { p.reverse(); u.reverse() }
            self.m.quad_uv(mat, p[0], p[1], p[2], p[3], u, if top[1] > 0.0 { [l, top[1]] } else { [0.0; 2] })
        }
    }
    /// glass all the way round
    fn pane(&mut self, s: f64, z0: f64, z1: f64) { let h = self.h; self.wall("Glass", s, z0, s, z1, false, [0.0, h]) }
    /// a beam all the way round, s0 outside, s1 inside. `skip`: o outside, t top, i inside, b bottom
    fn ring(&mut self, mat: &str, s0: f64, s1: f64, z0: f64, z1: f64, skip: &str) {
        let has = |c: char| !skip.contains(c);
        if has('o') { self.band(mat, s0, z0, s0, z1, false) }
        if has('t') { self.band(mat, s0, z1, s1, z1, false) }
        if has('i') { self.band(mat, s1, z0, s1, z1, true) }
        if has('b') { self.band(mat, s0, z0, s1, z0, true) }
    }
    /// A column: qf(t) = its place round the plan, sf(t) = its inset. It gets a joint where it turns a corner of the plan,
    /// so it folds cleanly.
    fn rail(&mut self, b: Bar, qf: impl Fn(f64) -> f64, sf: impl Fn(f64) -> f64, za: f64, zb: f64, n: usize) {
        let (p, nc) = (self.p, self.p.nc as f64);
        let (w, d, lift) = (b.w * p.k, b.d * p.k, b.lift * p.k);
        let step = |i: usize| if b.bent && !GOLD { bend(i, n, 1.0) } else { i as f64 / n as f64 };
        let mut ts: Vec<f64> = (0..=n).map(step).collect();
        let (q0, q1) = (qf(0.0), qf(1.0));
        if (q1 - q0).abs() > 1e-6 {
            let (lo, hi) = (q0.min(q1), q0.max(q1));
            for f in p.fold { for k in [-nc, 0.0, nc] {
                let f = f as f64 + k;
                if !(lo + 1e-4 < f && f < hi - 1e-4) { continue }
                let (mut x, mut y) = (0.0, 1.0);
                for _ in 0..40 { let c = (x + y) / 2.0; if (qf(c) < f) == (q1 > q0) { x = c } else { y = c } }
                let t = (x + y) / 2.0;
                // a joint close to it makes way
                if let Some(i) = (1..n).min_by(|a, b| (step(*a) - t).abs().partial_cmp(&(step(*b) - t).abs()).unwrap()) {
                    if (step(i) - t).abs() < 0.3 / n as f64 { ts.retain(|v| *v != step(i)) }
                }
                ts.push(t)
            } }
            ts.sort_by(|a, b| a.partial_cmp(b).unwrap());
        }
        let line: Vec<(V3, V3, f64)> = ts.iter().map(|&t| {
            let mut q = qf(t);
            for f in p.fold { for k in [-nc, 0.0, nc] { if (q - f as f64 - k).abs() < 1e-5 { q = f as f64 + k } } }
            let (c, o) = p.at(q, sf(t));
            let g = if b.inward { -1.0 } else { 1.0 };
            ([c[0] + o[0] * lift, c[1] + o[1] * lift, za + (zb - za) * t], [o[0] * g, o[1] * g, 0.0], 1.0 + b.grow * (1.0 - t))
        }).collect();
        let h = w / 2.0;
        let six = [[-h, -d * 0.45], [h, -d * 0.45], [h, d * 0.2], [h * 0.45, d * 0.55], [-h * 0.45, d * 0.55], [-h, d * 0.2]];
        let four = [[-h, -d * 0.45], [h, -d * 0.45], [h * 0.65, d * 0.5], [-h * 0.65, d * 0.5]];
        // (a flat front even far off: with two sides that meet in a ridge the sunny front of the crown turns grey)
        let sect: &[V2] = if self.m.near() || (self.m.mid() && b.whole) { &six } else { &four };
        let ns = sect.len();
        let rings: Vec<[V3; 6]> = (0..line.len()).map(|i| {
            let (c, o, g) = line[i];
            let t = norm(sub(line[(i + 1).min(line.len() - 1)].0, line[i.saturating_sub(1)].0));
            let o = norm(sub(o, mul(t, dot(o, t))));
            let r = cross(t, o);
            let mut k = [[0.0; 3]; 6];
            for (a, q) in k.iter_mut().zip(sect) { *a = add(c, add(mul(r, -q[0] * g), mul(o, q[1] * g))) }
            k
        }).collect();
        for (i, v) in rings.windows(2).enumerate() {
            // (where the crown's columns turn a corner one looks past the wall's end at their backs)
            let edge = b.bent && p.to_fold(qf((ts[i] + ts[i + 1]) / 2.0)) < 1.01;
            for a in (ts[i + 1] <= b.back && !edge) as usize..ns { let j = (a + 1) % ns; self.m.quad(b.mat, v[0][a], v[0][j], v[1][j], v[1][a]) }
        }
    }
    /// A bush: a rough ball of nu by nv faces, drawn up to level `upto`. `low`: it stands in earth, its lowest faces are
    /// never seen.
    #[allow(clippy::too_many_arguments)]
    fn blob(&mut self, mat: &str, c: V3, rx: f64, rz: f64, nu: usize, nv: usize, low: bool, upto: u8) {
        // (the same chances are drawn at every level)
        let ph = self.r.random() * 6.0;
        let rough: Vec<f64> = (0..nu * (nv - 1)).map(|_| 1.0 + (self.r.random() * 2.0 - 1.0) * 0.16).collect();
        if self.m.l > upto { return }
        let few = !GOLD && self.p.nc > 44;
        let (mu, mv) = self.m.pick((if few { nu.min(6) } else { nu }, if few || (low && !GOLD) { nv - 1 } else { nv }), (6, 3), (5, 2));
        let whole = self.m.near();
        let p = |i: usize, j: usize| -> V3 {
            let (f, a, end) = (-PI / 2.0 + PI * i as f64 / mv as f64, 2.0 * PI * j as f64 / mu as f64 + ph, i == 0 || i == mv);
            let k = if end || !whole { 1.0 } else { rough[(i - 1) * nu + j] };
            [c[0] + rx * f.cos() * a.cos() * k, c[1] + rx * f.cos() * a.sin() * k, c[2] + rz * f.sin() * if end { 1.0 } else { k }]
        };
        for i in (low && !GOLD) as usize..mv { for j in 0..mu {
            let j2 = (j + 1) % mu;
            if i == 0 { self.m.poly(mat, &[p(0, 0), p(1, j2), p(1, j)]) }
            else if i == mv - 1 { self.m.poly(mat, &[p(i, j), p(i, j2), p(mv, 0)]) }
            else { self.m.quad(mat, p(i, j), p(i, j2), p(i + 1, j2), p(i + 1, j)) }
        } }
    }
    fn tree(&mut self, x: f64, y: f64, z: f64, h: f64) {
        if self.m.mid() { self.m.loft("Trunk", &ngon(x, y, 0.17, 5, 0.0), &ngon(x, y, 0.10, 5, 0.0), z, z + h * 0.55) }
        let r = h * 0.30;
        self.blob("Leaf", [x, y, z + h * 0.66], r * self.m.pick(1.0, 1.0, 1.25), h * 0.27, 8, 5, false, 2);
        let a = self.r.random() * 6.0;
        for k in 0..3 {
            let b = a + k as f64 * 2.1;
            self.blob("Leaf", [x + b.cos() * r * 0.62, y + b.sin() * r * 0.62, z + h * (0.50 + 0.09 * k as f64)], r * 0.62, h * 0.17, 7, 4, false, 1)
        }
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    for s in ["Leaf", "Hedge"] { m.soft.push(s.into()) }
    let (w, d, n) = (lot.w, lot.d, lot.floors as f64);
    let h = n * FL;
    let short = w.min(d);
    // wide towers get bolder members, set in so nothing overhangs the lot
    let k = cl((short / 23.4).powf(0.4), 1.0, 1.3);
    let ch = (2.4 * k).min(if GOLD { w } else { short } * 0.105);
    let (nx, ny) = (ev((w - 2.0 * ch) / (2.9 * k)), ev((d - 2.0 * ch) / (2.9 * k)));
    let bays = [nx, 1, ny, 1, nx, 1, ny, 1];
    let mut fold = [0; 8];
    for i in 1..8 { fold[i] = fold[i - 1] + bays[i - 1] }
    let s1 = if if GOLD { w } else { short } > 14.0 { 1.55 * k } else { 0.8 };
    let s2 = s1 * 2.0;
    let p = Plan { w, d, k, e: (k - 1.0) * 0.5, ch, bays, fold, nc: bays.iter().sum(), s2, depth: (w * 0.27).min(s2 + ch + 3.3).min(if GOLD { w } else { short } * 0.30) };
    let (z1, z2) = (0.40 * h, 0.695 * h);
    let vz = (2.0 * FL).max((5.0 * FL).min(h * 0.065));
    let bz = (2.8 * FL).max((4.0 * FL).min(h * 0.078));
    let (cr, top, g) = (h * 0.885, h * 1.055, 0.34 * k);
    let mut t = T { m, r: Rand::new(7), p, h };
    t.ground();
    t.fans(bz);
    t.hall(bz);
    t.body([(bz + 0.4, z1 - vz / 2.0, 0.0, 0.0), (z1 + vz / 2.0, z2 - vz / 2.0, s1, 0.5), (z2 + vz / 2.0, cr, s2, 0.0)], if GOLD { g } else { 0.28 * k });
    for (zc, a, b, off) in [(z1, 0.0, s1, 0.0), (z2, s1, s2, 0.5)] { t.waist(zc - vz / 2.0, zc + vz / 2.0, a, b, off) }
    let (tg, zg) = t.crown(cr, top);
    // the plates, as shares of the height
    let (b0, w1, w2) = (bz / h, z1 / h, z2 / h);
    let bent = (0..8).map(|i| p.area(p.cin(tg * (i as f64 + 0.5) / 8.0) + 0.42)).sum::<f64>() / 8.0;
    let area = p.area(3.5 * k) * b0 + p.area(g) * (w1 - b0) + p.area(s1 + g) * (w2 - w1) + p.area(s2 + g) * (cr / h - w2) + bent * (zg - cr) / h;
    Info { area: area * n, ..Default::default() }
}

impl T<'_> {
    /// paving to the lot line, three broad steps, corner beds
    fn ground(&mut self) {
        let (w, d) = (self.p.w, self.p.d);
        self.m.bx("Stone", -w / 2.0, -d / 2.0, 0.0, w / 2.0, d / 2.0, 0.05, "b");
        let deep = if GOLD { 7.5 } else { self.p.core() + 0.3 };
        if !self.m.near() {
            self.band("Stone", 0.3, 0.05, 0.3, PF, false);
            self.band("Stone", 0.3, PF, deep, PF, false)
        } else { for k in 0..3 {
            let (s, z) = (0.18 + 0.34 * k as f64, 0.05 + k as f64 * 0.1333);
            self.band("Stone", s, z, s, z + 0.1333, false);
            self.band("Stone", s, z + 0.1333, if k < 2 { s + 0.34 } else { deep }, z + 0.1333, false)
        } }
        for sx in [-1.0, 1.0] { for sy in [-1.0, 1.0] {
            let (x, y, c) = (w / 2.0 - 0.12, d / 2.0 - 0.12, self.p.ch - 0.45);
            let mut t = [[sx * x, sy * y], [sx * (x - c), sy * y], [sx * x, sy * (y - c)]];
            if sx * sy < 0.0 { t.swap(1, 2) }
            self.m.prism("Frame", &t, 0.05, 0.55, None, None);
            let mid = [(t[0][0] + t[1][0] + t[2][0]) / 3.0, (t[0][1] + t[1][1] + t[2][1]) / 3.0];
            let g = t.map(|p| [mid[0] * 0.24 + p[0] * 0.76, mid[1] * 0.24 + p[1] * 0.76]);
            for i in 0..3 { let j = (i + 1) % 3; self.m.quad("Frame", at(t[i], 0.55), at(t[j], 0.55), at(g[j], 0.55), at(g[i], 0.55)) }
            if self.m.near() { self.m.poly("Hedge", &g.map(|p| at(p, 0.6))) } else { self.m.prism("Hedge", &g, 0.55, 1.0, Some("Hedge"), None) }
            for p in g { self.blob("Hedge", [p[0], p[1], 0.75], 0.36, 0.42, 7, 4, true, 0) }
            self.blob("Hedge", [(g[0][0] + g[1][0] + g[2][0]) / 3.0 + sx * 0.1, (g[0][1] + g[1][1] + g[2][1]) / 3.0 + sy * 0.1, 0.95], 0.5, 0.55, 7, 4, true, 0)
        } }
    }
    /// three ribs spring together from a cast foot, every second bay; a ring beam ties them
    fn fans(&mut self, bz: f64) {
        let p = self.p;
        let (k, sf, zf) = (p.k, 1.62 * p.k, PF + 0.95);
        let inset = move |t: f64| 0.30 * k + (sf - 0.30 * k) * (1.0 - smooth(t).powf(0.9));
        const PROF: [V3; 6] = [[PF, 0.98, 0.72], [PF + 0.22, 0.98, 0.72], [PF + 0.27, 0.86, 0.61], [PF + 0.55, 0.74, 0.54], [PF + 0.95, 0.68, 0.50], [PF + 1.0, 0.60, 0.42]];
        for j in (0..p.nc).step_by(2) {
            let j = j as f64;
            let q = p.wall(j, sf);
            let foot = |a: V3| -> Vec<V2> {
                [[-1.0, 0.55], [-0.55, 1.0], [0.55, 1.0], [1.0, 0.55], [1.0, -0.55], [0.55, -1.0], [-0.55, -1.0], [-1.0, -0.55]]
                .map(|c| [q.p[0] + (q.r[0] * c[0] * a[1] + q.o[0] * c[1] * a[2]) * k, q.p[1] + (q.r[1] * c[0] * a[1] + q.o[1] * c[1] * a[2]) * k]).to_vec()
            };
            if self.m.near() { for v in PROF.windows(2) { self.m.loft("Cast", &foot(v[0]), &foot(v[1]), v[0][0], v[1][0]) }
                let lid: Vec<V3> = foot(PROF[5]).iter().map(|c| at(*c, PROF[5][0])).collect();
                self.m.poly("Cast", &lid)
            } else if self.m.mid() {
                let four = |a: V3| -> Vec<V2> { foot(a).into_iter().step_by(2).collect() };
                self.m.loft("Cast", &four(PROF[1]), &four([0.0, 0.66, 0.48]), PF, zf + 0.05)
            }
            let (zf, back) = (self.m.pick(zf, zf, PF), if self.m.near() { 0.0 } else { 2.0 });
            if self.m.mid() { self.rail(Bar { w: 0.40, d: 0.84, lift: 0.10, grow: 0.15, back, ..BAR }, |_| j, inset, zf, bz - 0.2, self.steps(8, 6, 5, 4, 2)) };
            for s in [-1.0, 1.0] {
                let o0 = 0.30 * k / p.bay(j + s * 0.02, sf);
                self.rail(Bar { w: 0.46, d: 0.74, lift: if s > 0.0 { 0.03 } else { 0.0 }, grow: 0.12, back, ..BAR }, |t| j + s * (o0 + (0.98 - o0) * t.powf(2.1)), inset, zf, bz - 0.2, self.steps(12, 9, 7, 5, 1))
            }
        }
        // the ring beam, with a shadow gap and a coping
        if !self.m.mid() { return self.ring("Frame", -0.5 * k, 0.5 * k, bz - 0.55, bz + 0.62, "ib") }
        self.ring("Frame", -0.44 * k, 1.4 * k, bz - 0.55, bz + 0.35, "i");
        self.ring("Frame", -0.54 * k, 0.5 * k, bz + 0.35, bz + 0.62, "i");
        self.band("Soffit", 1.3 * k, bz - 0.5, 3.5 * k + 4.0, bz - 0.5, true);
        if self.m.near() { self.band("Light", 2.2, bz - 0.53, 2.5, bz - 0.53, true) }
    }
    /// the glass hall behind the fans, its doors, and planted troughs between the feet that have none
    fn hall(&mut self, bz: f64) {
        let p = self.p;
        let (k, nc) = (p.k, p.nc);
        let (hs, hb) = (3.5 * k, bz - 0.5);
        let sc = p.core();
        if self.m.mid() { for q2 in (0..2 * nc).step_by(self.m.pick(1, 2, 2)) { let q = q2 as f64 / 2.0; self.rail(Bar { mat: "Metal", w: if q2 % 2 == 1 { 0.13 } else { 0.2 }, d: 0.34, ..BAR }, |_| q, |_| hs, PF, hb, 1) } }
        if self.m.near() { for z in [PF + 3.3, PF + 6.7] { if z < PF + 4.0 || hb > PF + 9.0 { self.ring("Metal", hs - 0.13, hs + 0.13, z - 0.1, z + 0.1, "") } }
            self.ring("Metal", hs - 0.2, hs + 0.2, PF, PF + 0.18, "b") }
        // no glass on the two fronts the players see: one looks into the lit hall
        let (ga, gb) = (p.corners(hs), p.corners(hs + 0.04));
        for i in 3..8 {
            for (r, back) in [(ga, false), (gb, true)] {
                let (a, b) = (r[i], r[(i + 1) % 8]);
                let l = dist(a, b);
                let (mut q, mut u) = ([at(a, PF), at(b, PF), at(b, hb), at(a, hb)], [[0.0, PF], [l, PF], [l, hb], [0.0, hb]]);
                if back { q.reverse(); u.reverse() }
                self.m.quad_uv("Lobby", q[0], q[1], q[2], q[3], u, [l, hb])
            }
        }
        self.band("Core", sc, PF, sc, hb, false);
        self.band("Light", sc - 0.06, hb - 1.0, sc - 0.06, hb - 0.72, false);
        if self.m.near() { for j in 0..nc { self.rail(Bar { mat: "Soffit", w: 0.3, d: 0.24, back: 2.0, ..BAR }, |_| j as f64 + 0.5, |_| sc - 0.05, PF, hb - 1.1, 1) } }
        let (nx, ny) = (p.bays[0], p.bays[2]);
        let mut ent: Vec<usize> = vec![];
        for (f, c) in [nx / 2, nx + 1 + ny / 2, nx + 2 + ny + nx / 2, 2 * nx + ny + 3 + ny / 2].into_iter().enumerate() {
            for a in if c % 2 == 1 { vec![c] } else { vec![c - 1, c + 1] } {
                ent.push(a);
                let (l, a) = (p.wall(a as f64, hs), a as f64);
                if self.m.mid() { self.door(l, 4.4f64.min(2.0 * p.bay(a, hs) - 1.0)) }
                self.canopy(l, 4.3f64.min(2.0 * p.bay(a, 1.62 * k) - 2.0), hs + if f < 2 { 0.42 } else { -0.2 })
            }
        }
        for a in (1..nc).step_by(2) {
            if ent.contains(&a) || p.to_fold(a as f64) < 1.0 { continue }
            let l = p.wall(a as f64, 1.62 * k);
            let wd = 2.0 * p.bay(a as f64, 1.62 * k) - 2.7 * k;
            if self.m.mid() { l.bx(self.m, "Frame", -wd / 2.0, wd / 2.0, -0.42, 0.42, PF, PF + 0.5, "b") }
            if self.m.l == 1 { l.bx(self.m, "Hedge", -wd / 2.0 + 0.1, wd / 2.0 - 0.1, -0.36, 0.36, PF + 0.5, PF + 1.05, "b") }
            if self.m.near() {
                l.bx(self.m, "Bronze", -wd / 2.0 + 0.1, wd / 2.0 - 0.1, -0.32, 0.32, PF + 0.5, PF + 0.55, "b");
                l.bx(self.m, "Hedge", -wd / 2.0 + 0.16, wd / 2.0 - 0.16, -0.26, 0.26, PF + 0.55, PF + 0.62, "b");
            }
            let n = ((wd / 0.75) as i64).max(2);
            for i in 0..n {
                let x = -wd / 2.0 + wd * (i as f64 + 0.5) / n as f64;
                let rz = 0.36 + 0.12 * self.r.random();
                self.blob("Hedge", [l.p[0] + l.r[0] * x, l.p[1] + l.r[1] * x, PF + 0.82], 0.44, rz, 7, 4, true, 0)
            }
        }
    }
    /// a revolving door in a bronze portal, a pair of swing doors either side where there is room
    fn door(&mut self, l: Wall, wd: f64) {
        let h = PF + 3.0;
        l.bx(self.m, "Bronze", -wd / 2.0 - 0.35, -wd / 2.0, -0.35, 0.45, PF, PF + 4.6, "");
        l.bx(self.m, "Bronze", wd / 2.0, wd / 2.0 + 0.35, -0.35, 0.45, PF, PF + 4.6, "");
        l.bx(self.m, "Bronze", -wd / 2.0 - 0.35, wd / 2.0 + 0.35, -0.35, 0.45, PF + 4.6, PF + 4.95, "");
        l.bx(self.m, "Bronze", -wd / 2.0, wd / 2.0, -0.2, 0.2, h, h + 0.22, "");
        for e in [-1.0, 1.0] { let x = e * (wd / 2.0 + 0.175); l.bx(self.m, "Light", x - 0.05, x + 0.05, 0.45, 0.5, PF + 0.5, PF + 4.2, "") }
        let (c, rr) = ([l.p[0] + l.o[0] * 0.1, l.p[1] + l.o[1] * 0.1], if GOLD { 1.3 } else { 1.3f64.min(wd / 2.0 - 0.02) });
        self.m.prism("Bronze", &ngon(c[0], c[1], rr + 0.08, 12, 0.0), h - 0.32, h + 0.28, Some("Bronze"), Some("Bronze"));
        if !self.m.near() { return }
        for q in ngon(c[0], c[1], rr, 12, 0.0).iter().step_by(2) { self.m.prism("Bronze", &ngon(q[0], q[1], 0.07, 4, 0.0), PF, h - 0.3, None, None) }
        for i in 0..4 {
            let b = PI / 4.0 + i as f64 * PI / 2.0;
            let (o, v) = ([b.cos(), b.sin()], [b.sin() * 0.025, -b.cos() * 0.025]);
            let e = [c[0] + o[0] * (rr - 0.1), c[1] + o[1] * (rr - 0.1)];
            let (c1, e1, c2, e2) = ([c[0] + v[0], c[1] + v[1]], [e[0] + v[0], e[1] + v[1]], [c[0] - v[0], c[1] - v[1]], [e[0] - v[0], e[1] - v[1]]);
            let (a, z) = (PF + 0.05, h - 0.32);
            self.m.quad("Lobby", at(c1, a), at(e1, a), at(e1, z), at(c1, z));
            self.m.quad("Lobby", at(e2, a), at(c2, a), at(c2, z), at(e2, z))
        }
        for e in [-1.0, 1.0] {
            let (a, b) = (e * (rr + 0.12), e * (wd / 2.0));
            let (x0, x1) = (a.min(b), a.max(b));
            if x1 - x0 <= 0.5 { continue }
            l.bx(self.m, "Bronze", x0, x0 + 0.09, -0.06, 0.06, PF, h, "");
            l.bx(self.m, "Bronze", x1 - 0.09, x1, -0.06, 0.06, PF, h, "");
            l.bx(self.m, "Bronze", x0, x1, -0.06, 0.06, PF, PF + 0.25, "");
            let c = (x0 + x1) / 2.0;
            l.bx(self.m, "Frame", c - 0.03, c + 0.03, 0.06, 0.14, PF + 0.8, PF + 1.9, "")
        }
    }
    fn canopy(&mut self, l: Wall, wd: f64, out: f64) {
        let z = PF + 3.62;
        if !self.m.mid() { return l.bx(self.m, "Frame", -wd / 2.0, wd / 2.0, 0.2, out, z, z + 0.30, "") }
        l.bx(self.m, "Bronze", -wd / 2.0, wd / 2.0, 0.2, out, z, z + 0.16, "");
        l.bx(self.m, "Frame", -wd / 2.0 + 0.12, wd / 2.0 - 0.12, 0.2, out - 0.12, z + 0.16, z + 0.30, "b");
        l.bx(self.m, "Light", -wd / 2.0 + 0.5, wd / 2.0 - 0.5, 0.9, out - 0.6, z - 0.04, z, "")
    }
    /// straight pale columns over glass, slim mullions between: (from, to, inset, places shifted by)
    fn body(&mut self, tiers: [(f64, f64, f64, f64); 3], g: f64) {
        for (a, b, s, off) in tiers {
            self.pane(s + g, a - 0.3, b + 0.2);
            for j in 0..self.p.nc {
                let q = j as f64 + off;
                self.rail(Bar { back: self.back(q), whole: true, ..BAR }, |_| q, |_| s, a, b, 1);
                if self.m.near() { self.rail(Bar { mat: "Metal", w: 0.13, d: 0.2, back: 2.0, ..BAR }, |_| q + 0.5, |_| s + g - 0.08, a, b, 1) }
            }
        }
    }
    /// columns split and lean in over a planted ledge, from za (inset s0) to zb (inset s1)
    fn waist(&mut self, za: f64, zb: f64, s0: f64, s1: f64, off: f64) {
        let (p, k) = (self.p, self.p.k);
        let (sw, zg) = (s1 + 0.95 * k, za + 3.5f64.min((zb - za) * 0.42));
        self.ring("Frame", s0 - 0.46 * k, s0 + 0.5 * k, za - 0.30, za + 0.30, "i");
        self.ring("Frame", s1 - 0.46 * k, s1 + 0.4 * k, zb - 0.30, zb + 0.30, "i");
        self.pane(sw, za, zg);
        if self.m.near() {
            self.band("Hedge", s0 + 0.5 * k, za + 0.12, sw, za + 0.12, false);
            self.band("Frame", s0 + 0.5 * k, za + 0.1, s0 + 0.5 * k, za + 0.3, true);
            self.ring("Frame", sw - 0.18, sw, zg - 0.12, zg + 0.18, "i");
            self.band("Louvre", sw, zg, sw, zb - 0.2, false);
        } else {
            // the bushes are one bank of leaves, the blades and what is behind them one face in their mean colour
            self.band("Hedge", s0 + 0.45 * k, za + 0.3, s0 + 0.8 * k, za + 0.85, false);
            self.band("Hedge", s0 + 0.8 * k, za + 0.85, sw, za + 0.75, false);
            self.band("Vent", sw - 0.12, zg, sw - 0.12, zb - 0.2, false)
        }
        if self.m.mid() { self.band("Soffit", if GOLD { s1 - 0.2 } else { s1 + 0.4 * k }, zb - 0.29, sw, zb - 0.29, true) }
        let n = (((zb - zg - 0.5) / 0.62) as i64).max(4);
        if self.m.near() { for q in 0..n {
            let z = zg + 0.3 + (zb - 0.35 - zg - 0.3) * q as f64 / n as f64;
            self.band("Blade", sw - 0.24, z, sw - 0.24, z + 0.09, false);
            self.band("Blade", sw - 0.24, z + 0.09, sw - 0.02, z + 0.36, false)
        } }
        if self.m.near() { for j in 0..p.nc { self.rail(Bar { w: 0.2, d: 0.44, back: 2.0, ..BAR }, |_| j as f64 + off, |_| sw - 0.05, za, zb, 1) } }
        for q in 0..3 * p.nc {
            let (c, _) = p.at(q as f64 / 3.0 + 0.17, s0 + (1.02 + 0.28 * (q % 2) as f64) * k);
            let g = 0.5 + 0.28 * self.r.random();
            self.blob("Hedge", [c[0], c[1], za + 0.25 + g * 0.55], 0.62 * k, g, 6, 4, true, 0)
        }
        for j in 0..p.nc { for e in [-0.5, 0.5] {
            self.rail(Bar { w: 0.48, d: 0.75, lift: if e > 0.0 { 0.05 } else { 0.0 }, back: if GOLD { 0.0 } else { self.back(j as f64 + off) }, ..BAR }, |t| j as f64 + off + e * t.powf(1.2), |t| s0 + (s1 - s0) * t, za, zb, self.steps(4, 3, 2, 2, 1))
        } }
    }
    /// columns bend in and cross like a basket. Gives the garden floor in it: its share of the crown's height, its height
    fn crown(&mut self, cr: f64, top: f64) -> (f64, f64) {
        let (p, k, nc, h) = (self.p, self.p.k, self.p.nc, self.h);
        let zt_ = top - cr;
        let zt = |t: f64| cr + zt_ * t;
        let dg = cl(zt_ * 0.23, 5.2, 9.0);
        let tg = 1.0 - dg / zt_;
        let zg = zt(tg);
        let tp = 1.0 - (dg * 0.40).max(2.2) / zt_; // panels stop here, the basket is open above
        for j in 0..nc { for e in [-1.0, 1.0] {
            self.rail(Bar { w: 0.46, d: 0.62, lift: if e > 0.0 { 0.10 } else { 0.0 }, back: if GOLD { 0.0 } else { tp }, bent: true, ..BAR }, |t| j as f64 + e * MM * t.powf(EX), |t| p.cin(t), cr - 0.2, top, self.steps(16, 10, 8, 5, 3))
        } }
        let kp = self.m.pick(14, 5, 3);
        let step = |i: usize| if GOLD { tp * i as f64 / kp as f64 } else { bend(i, kp, tp) };
        // (close behind the columns: past a cut corner one sees the sky between the two)
        let pan = |i: usize| p.cin(step(i)) + if GOLD { 0.42 } else if i == 0 { 0.34 } else { 0.26 } * k;
        for i in 0..kp { self.band("Panel", pan(i), zt(step(i)), pan(i + 1), zt(step(i + 1)), false) }
        let inn = 0.95 * k;
        let inf = move |t: f64| inn - 0.55 * k * ((t - tp) / (1.0 - tp)).max(0.0);
        let ki = self.m.pick(4, 2, 1);
        for i in 0..ki {
            let f = |i: i32| tg + (tp - tg) * i as f64 / ki as f64;
            let (a, b) = (f(i), f(i + 1));
            self.band("Liner", p.cin(a) + inn, zt(a), p.cin(b) + inn, zt(b), true)
        }
        self.ring("Frame", p.cin(tp) + if GOLD { 0.30 } else { 0.20 } * k, p.cin(tp) + inn + 0.25, zt(tp) - 0.2, zt(tp) + 0.2, "");
        if self.m.mid() { for j in 0..nc { self.rail(Bar { w: 0.22, d: 0.42, back: if GOLD { 0.0 } else { 2.0 }, inward: true, ..BAR }, |_| j as f64, |t| { let t = tg + (1.0 - tg) * t; p.cin(t) + inf(t) + 0.02 }, zg, top, self.steps(6, 4, 3, 2, 2)) } }
        let st = p.cin(1.0);
        self.ring("Frame", st - 0.50 * k, st + 0.72 * k, top - 0.32, top + 0.14, "");
        if self.m.near() { self.band("Light", st + 0.72 * k + 0.03, top - 0.24, st + 0.72 * k + 0.03, top + 0.02, true) }
        // a pleated edge: it rises to a point over every column
        let (low, high, z) = (top + 0.40, top + 0.40 + 0.62 * k, top + 0.12);
        if !self.m.mid() { self.ring("Frame", st - 0.30 * k, st + 0.16 * k, z, (low + high) / 2.0, "b") } else { for q2 in 0..2 * nc {
            let (q, r) = (q2 as f64 / 2.0, (q2 + 1) as f64 / 2.0);
            let (h0, h1) = if q2 % 2 == 0 { (high, low) } else { (low, high) };
            let [a, b] = [q, r].map(|q| p.at(q, st - 0.30 * k).0);
            let [c, d] = [q, r].map(|q| p.at(q, st + 0.16 * k).0);
            self.m.quad("Frame", at(a, z), at(b, z), at(b, h1), at(a, h0));
            self.m.quad("Frame", at(d, z), at(c, z), at(c, h0), at(d, h1));
            self.m.quad("Frame", at(a, h0), at(b, h1), at(d, h1), at(c, h0))
        } }
        // glass rises into the pointed arches between the columns
        let ts = (0.5 / MM).powf(1.0 / EX);
        for j in 0..nc {
            let mut prev: Option<[V3; 2]> = None;
            let n = self.m.pick(6, 3, 1);
            for i in 0..=n {
                let t = ts * i as f64 / n as f64;
                let z = cr - 0.2 + (zt_ + 0.2) * t;
                let (mut qa, mut qb) = (j as f64 + MM * t.powf(EX), j as f64 + 1.0 - MM * t.powf(EX));
                if qb < qa { qa = (qa + qb) / 2.0; qb = qa }
                let s = p.cin(t) + if GOLD { 0.30 } else { 0.18 - 0.04 * (t / ts) } * k;
                let cur = [at(p.at(qa + 1e-4, s).0, z), at(p.at((qb - 1e-4).max(qa + 1e-4), s).0, z)];
                if let Some(o) = prev {
                    let l = dist(xy(o[0]), xy(o[1])).max(0.05);
                    self.m.quad_uv("Glass", o[0], o[1], cur[1], cur[0], [[0.0, o[0][2]], [l, o[0][2]], [l, z], [0.0, z]], [l, h])
                }
                prev = Some(cur)
            }
        }
        self.garden(tg, zg, dg, inn, |t| p.cin(t) + inf(t));
        (tg, zg)
    }
    /// The sky garden: a planted edge, trees, a pavilion, lawns. `wall(t)`: how far in the basket's inside is.
    fn garden(&mut self, tg: f64, zg: f64, dg: f64, inn: f64, wall: impl Fn(f64) -> f64) {
        let (p, h) = (self.p, self.h);
        let (w, d) = (p.w, p.d);
        let s = p.cin(tg) + inn;
        self.m.poly("Stone", &p.corners(s).map(|q| at(q, zg)));
        let (fx, fy) = (w / 2.0 - s - p.e, d / 2.0 - s - p.e);
        let bw = cl(fx * 0.27, 1.5, 2.6);
        self.band("Frame", s + bw, zg, s + bw, zg + 0.5, true);
        self.band("Frame", s + bw - 0.25, zg + 0.5, s + bw, zg + 0.5, false);
        if self.m.near() {
            self.band("Hedge", s, zg + 0.42, s + bw - 0.25, zg + 0.42, false);
            self.band("Frame", s + bw - 0.25, zg + 0.4, s + bw - 0.25, zg + 0.5, false)
        } else {
            self.band("Hedge", s, zg + 0.95, s + bw * 0.62, zg + 0.95, false);
            self.band("Hedge", s + bw * 0.62, zg + 0.95, s + bw - 0.25, zg + 0.5, false)
        }
        let nb = (4.0 * (fx + fy) / 1.35) as usize;
        for i in 0..nb {
            let (c, _) = p.at((p.nc * i) as f64 / nb as f64, s + bw * (0.38 + 0.2 * (i % 2) as f64));
            let g = 0.45 + 0.4 * self.r.random();
            self.blob("Hedge", [c[0], c[1], zg + 0.42 + g * 0.6], 0.72, g, 6, 4, true, 0)
        }
        let (ix, iy) = (fx - bw, fy - bw); // the clear paved court
        // trees along the walls: each stands where its canopy clears the leaning basket
        let tree = |t: &mut Self, mut x: f64, mut y: f64, across: bool| {
            let h = dg * (0.66 + 0.14 * t.r.random());
            let u = tg + (1.0 - tg) * h * 0.75 / dg;
            let lim = if across { w } else { d } / 2.0 - wall(u) - 0.45 - h * 0.36;
            let v = if across { &mut x } else { &mut y };
            *v = if *v > 0.0 { 1.0 } else { -1.0 } * v.abs().min(if GOLD { lim } else { lim.max(0.0) });
            if t.m.mid() && ((across && x.abs() < ix + 0.35) || (!across && y.abs() < iy + 0.35)) {
                let (a, b) = (ngon(x, y, 0.85, 10, 0.0), ngon(x, y, 0.68, 10, 0.0));
                t.m.prism("Frame", &a, zg, zg + 0.45, None, None);
                let b3: Vec<V3> = b.iter().map(|p| at(*p, zg + 0.445)).collect();
                t.m.poly("Hedge", &b3);
                for i in 0..10 { let k = (i + 1) % 10; t.m.quad("Frame", at(a[i], zg + 0.45), at(a[k], zg + 0.45), at(b[k], zg + 0.45), at(b[i], zg + 0.45)) }
            }
            t.tree(x, y, zg + 0.4, h)
        };
        let nt = round_even(2.0 * iy / 5.4).max(2.0);
        let along = |i: i32, n: f64, l: f64| -l + 2.0 * l * (i as f64 + 0.5) / n;
        for i in 0..nt as i32 { tree(self, -ix - bw * 0.3, along(i, nt, iy) + 0.4, true) }
        if ix > 5.0 {
            for i in 0..nt as i32 { tree(self, ix + bw * 0.3, along(i, nt, iy), true) }
            let n = round_even(2.0 * ix / 5.4).max(2.0);
            for i in 0..n as i32 { tree(self, along(i, n, ix), iy + bw * 0.3, false) }
        }
        // the pavilion: a small glass room under a thin pale roof with a lantern
        let (px, pd) = (cl(ix - 1.6, 1.6, 5.5).min(if GOLD { 9.0 } else { ix - 0.75 }), cl(iy * 0.26, 1.7, 3.8));
        let (py, ph) = (iy - pd - 1.0, 3.2f64.min(dg * 0.6));
        let room = GOLD || (px > 1.3 && iy > pd + 1.8); // a slender tower has a garden only
        if room {
            for e in edges(&rect(-px, py - pd, px, py + pd)) {
                self.m.glass("Glass", e.a, [e.a[0] + e.d[0] * e.l, e.a[1] + e.d[1] * e.l], zg, zg + ph, h, 0.0, 0.0, None);
                let n = round_even(e.l / 1.6).max(2.0);
                for i in 0..n as i32 {
                    let u = e.l * i as f64 / n;
                    self.m.obox("Frame", [e.a[0] + e.d[0] * u + e.o[0] * 0.05, e.a[1] + e.d[1] * u + e.o[1] * 0.05, zg], [e.d[0], e.d[1], 0.0], [-e.o[0], -e.o[1], 0.0], UP, 0.16, 0.26, ph, "bt")
                }
            }
            self.m.bx("Frame", -px - 0.7, py - pd - 0.8, zg + ph, px + 0.7, py + pd + 0.5, zg + ph + 0.28, "");
            self.m.bx("Lobby", -px * 0.72, py - pd * 0.6, zg + ph + 0.28, px * 0.72, py + pd * 0.6, zg + ph + 0.62, "b");
            let nb = round_even(px * 1.44 / 0.7).max(4.0);
            for i in 0..=nb as i32 { let x = -px * 0.72 + px * 1.44 * i as f64 / nb; self.m.bx("Frame", x - 0.09, py - pd * 0.6 - 0.1, zg + ph + 0.28, x + 0.09, py + pd * 0.6 + 0.1, zg + ph + 0.74, "b") }
        }
        // lawns with a tree each, south of the pavilion
        let (y0, y1, pw) = (-iy + 1.1, if room { py - pd - 1.7 } else { iy - 1.1 }, 1.5);
        let (gx, gy) = (round_even((2.0 * ix - 1.6) / 7.5).max(1.0), round_even((y1 - y0) / 7.0).max(1.0));
        for i in 0..gx as i32 { for j in 0..gy as i32 {
            let a = -ix + 1.2 + (2.0 * ix - 2.4 + pw) * i as f64 / gx;
            let b = a + (2.0 * ix - 2.4 + pw) / gx - pw;
            let c = y0 + (y1 - y0 + pw) * j as f64 / gy;
            let d = c + (y1 - y0 + pw) / gy - pw;
            let odd = (i + j) % 2 == 1;
            let th = dg * (0.55 + 0.12 * self.r.random());
            if !GOLD && (b - a < 1.4 || d - c < 1.4) { continue }
            self.m.bx("Frame", a, c, zg, b, d, zg + 0.36, "bt");
            if !self.m.near() { self.flat("Lawn", [a, c, b, d], zg + 0.36) } else {
                for q in [[a, c, b, c + 0.22], [a, d - 0.22, b, d], [a, c + 0.22, a + 0.22, d - 0.22], [b - 0.22, c + 0.22, b, d - 0.22]] { self.flat("Frame", q, zg + 0.36) }
                self.flat("Lawn", [a + 0.2, c + 0.2, b - 0.2, d - 0.2], zg + 0.345)
            }
            self.tree((a + b) / 2.0 + if gx > 1.0 { if odd { 0.5 } else { -0.5 } } else { 0.0 }, c + (d - c) * if odd { 0.35 } else { 0.5 }, zg + 0.3, th)
        } }
    }
    fn flat(&mut self, mat: &str, q: [f64; 4], z: f64) { let r = rect(q[0], q[1], q[2], q[3]); self.m.quad(mat, at(r[0], z), at(r[1], z), at(r[2], z), at(r[3], z)) }
}
