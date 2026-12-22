//! RIPPLED BALCONIES, after Aqua (Chicago, Studio Gang, 2009) and St. Regis Chicago (2020): a tower drawn by its floor
//! edges alone. Every floor is a pale slab that reaches 0.4 to 3.5 m past the glass in long soft waves, each a little
//! different from the one below: hills of balconies, pools of dark glass.
//! SHAPE 1 hills, 2 stems, 3 soft terraces. STREET 1 porch, 2 shops, 3 garden pavilion.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// the paving lies this high
const PZ: f64 = 0.12;
type R4 = [f64; 4];

fn ro(x: f64) -> i64 { round_even(x) as i64 }
fn inset(r: R4, k: f64) -> R4 { [r[0] + k, r[1] + k, r[2] - k, r[3] - k] }
fn lerp(a: f64, b: f64, k: f64) -> f64 { a + (b - a) * k }
fn wide(r: R4) -> f64 { r[2] - r[0] }
fn deep(r: R4) -> f64 { r[3] - r[1] }

/// Chance that hangs on a place, not on the order of the calls: the same at every level of detail.
struct Dice(u64);
impl Dice {
    fn at(x: f64, y: f64, z: f64) -> Dice { let q = |v: f64| (v * 100.0).round() as i64 as u64; Dice(q(x).wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ q(y).wrapping_mul(0xc2b2_ae3d_27d4_eb4f) ^ q(z).wrapping_mul(0x1656_67b1_9e37_79f9) ^ 0x51ab) }
    fn random(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((z ^ (z >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn uniform(&mut self, a: f64, b: f64) -> f64 { a + (b - a) * self.random() }
}

/// A round-cornered outline, counter-clockwise from the south west: points, the way each looks, and how far round it is (0 to 1).
#[derive(Clone)]
struct Ring { p: Vec<V2>, n: Vec<V2>, t: Vec<f64>, l: f64, rad: f64, area: f64 }
impl Ring {
    fn new(r: R4, rad: f64, step: f64, arc: usize) -> Ring { Ring::like(r, rad, r, step, arc) }
    /// the same with as many points as the outline on rectangle `m` has, whatever the size of r
    fn like(r: R4, rad: f64, m: R4, step: f64, arc: usize) -> Ring {
        let many = |k: usize| { let l = if k % 2 == 0 { wide(m) } else { deep(m) } - 2.0 * rad.min(wide(m) * 0.499).min(deep(m) * 0.499); ro(l / step).max(1) };
        let rad = rad.min(wide(r) * 0.499).min(deep(r) * 0.499).max(0.05);
        let q = inset(r, rad);
        let (lx, ly, la) = (wide(q), deep(q), rad * PI / 2.0);
        let l = 2.0 * (lx + ly) + 4.0 * la;
        let mut g = Ring { p: vec![], n: vec![], t: vec![], l, rad, area: wide(r) * deep(r) - (4.0 - PI) * rad * rad };
        let mut u = 0.0;
        for (k, c, len) in [(0, [q[0], q[1]], lx), (1, [q[2], q[1]], ly), (2, [q[2], q[3]], lx), (3, [q[0], q[3]], ly)] {
            let a = -PI / 2.0 + PI / 2.0 * k as f64;
            let (n, d) = ([a.cos(), a.sin()], [-a.sin(), a.cos()]);
            let m = many(k);
            for i in 0..m {
                let v = len * i as f64 / m as f64;
                g.p.push([c[0] + n[0] * rad + d[0] * v, c[1] + n[1] * rad + d[1] * v]);
                g.n.push(n);
                g.t.push((u + v) / l);
            }
            u += len;
            let c = [c[0] + d[0] * len, c[1] + d[1] * len];
            for i in 0..arc {
                let e = a + PI / 2.0 * i as f64 / arc as f64;
                g.p.push([c[0] + e.cos() * rad, c[1] + e.sin() * rad]);
                g.n.push([e.cos(), e.sin()]);
                g.t.push((u + la * i as f64 / arc as f64) / l);
            }
            u += la;
        }
        g
    }
    fn len(&self) -> usize { self.p.len() }
    /// the point at t (0 to 1) of the way round, and the way it looks
    fn place(&self, t: f64) -> (V2, V2) {
        let (t, n) = (t.rem_euclid(1.0), self.len());
        let i = self.t.partition_point(|q| *q <= t).max(1) - 1;
        let (a, b, e) = (i, (i + 1) % n, if i + 1 == n { 1.0 } else { self.t[i + 1] });
        let k = (t - self.t[a]) / (e - self.t[a]).max(1e-9);
        (lerp2(self.p[a], self.p[b], k), lerp2(self.n[a], self.n[b], k))
    }
    fn out(&self, i: usize, o: f64) -> V2 { [self.p[i][0] + self.n[i][0] * o, self.p[i][1] + self.n[i][1] * o] }
    /// the outline `o` further out, everywhere
    fn grow(&self, o: f64) -> Vec<V2> { (0..self.len()).map(|i| self.out(i, o)).collect() }
    fn wave(&self, off: &[f64]) -> Vec<V2> { (0..self.len()).map(|i| self.out(i, off[i])).collect() }
}

fn inside(p: V2, q: &[V2]) -> bool {
    let (mut c, n) = (false, q.len());
    for i in 0..n { let (a, b) = (q[i], q[(i + 1) % n]); if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0] { c = !c } }
    c
}
/// The place on a round-cornered outline (rectangle r, corners rad) nearest to p, which lies outside.
fn cling(r: R4, rad: f64, p: V2) -> V2 {
    let q = inset(r, rad);
    let c = [cl(p[0], q[0], q[2]), cl(p[1], q[1], q[3])];
    let l = (p[0] - c[0]).hypot(p[1] - c[1]).max(1e-9);
    [c[0] + (p[0] - c[0]) / l * rad, c[1] + (p[1] - c[1]) / l * rad]
}
/// A pond's outline: an oval with a slow bend in it.
fn pond(x: f64, y: f64, rx: f64, ry: f64, bend: f64, n: usize) -> Vec<V2> {
    (0..n).map(|i| { let a = 2.0 * PI * i as f64 / n as f64; let (c, s) = (a.cos(), a.sin()); let k = 1.0 - 0.13 * (2.0 * a).cos().powi(2); [x + rx * c * k, y + ry * (s * (1.0 - 0.16 * bend * c) + 0.30 * bend * ((1.0 - c * c) - 0.5))] }).collect()
}
/// the outline moved in (or, below nothing, out) by k
fn shrink(q: &[V2], k: f64) -> Vec<V2> {
    let n = q.len();
    (0..n).map(|i| { let (a, b) = (q[(i + n - 1) % n], q[(i + 1) % n]); let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-6); [q[i][0] - (b[1] - a[1]) / l * k, q[i][1] + (b[0] - a[0]) / l * k] }).collect()
}

/// Where the points of a smaller outline g (on q) lie on the outline `b` (on rb) it shares its west and north sides with (and the east one, if that has not stepped back yet), so
/// that a wave goes straight up there: how far round b, and how much the sides that stepped back go their own way (0 to 1).
fn follow(g: &Ring, q: R4, b: &Ring, rb: R4) -> Vec<(f64, f64)> {
    // (counted from the middle of the north west corner)
    let (cg, cb) = (g.l - deep(q) - g.rad * 0.356, b.l - deep(rb) - b.rad * 0.356);
    let west = deep(q) - g.rad * 0.43;
    let north = wide(q) - g.rad * 0.43 + if rb[2] - q[2] < 0.01 { west - 2.0 } else { 0.0 };
    g.t.iter().map(|t| {
        let mut s = t * g.l - cg;
        if s > west + (g.l - west - north) / 2.0 { s -= g.l }
        if s < -north - (g.l - west - north) / 2.0 { s += g.l }
        let own = (s - west).max(-north - s).max(0.0);
        ((cb + cl(s, -north - 3.0, west + 3.0)).rem_euclid(b.l) / b.l, smooth(own / 6.0))
    }).collect()
}

/// The corners of a closed outline that have to stay so that none of the others is further than tol from it (twice that
/// on the sides that lie in the shade).
fn corners(p: &[V2], tol: f64, shade: &dyn Fn(V2, V2) -> bool) -> Vec<usize> {
    let n = p.len();
    let mut keep = vec![false; n];
    let far = (0..n).max_by(|a, b| { let q = |i: usize| (p[i][0] - p[0][0]).hypot(p[i][1] - p[0][1]); q(*a).total_cmp(&q(*b)) }).unwrap_or(0);
    (keep[0], keep[far]) = (true, true);
    let mut todo = vec![(0, far), (far, n)];
    while let Some((a, b)) = todo.pop() {
        let (s, e) = (p[a], p[b % n]);
        let l = (e[0] - s[0]).hypot(e[1] - s[1]).max(1e-9);
        let off = |i: usize| ((p[i][0] - s[0]) * (e[1] - s[1]) - (p[i][1] - s[1]) * (e[0] - s[0])).abs() / l * if shade(p[(i + n - 1) % n], p[(i + 1) % n]) { 0.5 } else { 1.0 };
        let Some(i) = (a + 1..b).max_by(|x, y| off(*x).total_cmp(&off(*y))) else { continue };
        if off(i) > tol { keep[i] = true; todo.push((a, i)); todo.push((i, b)) }
    }
    (0..n).filter(|i| keep[*i]).collect()
}

/// The landscape: hills on a wrapped map of the tower (how far round, which floor), every second row half a step aside.
struct Hill { t: f64, f: f64, rt: f64, rf: f64, lean: f64, k: f64 }
struct Land { hills: Vec<Hill>, lo: f64, hi: f64, calm: f64, soft: f64 }
impl Land {
    /// `see`: the part of the way round that the players see most (south and east); of a few landscapes the one that shows
    /// both hills and pools there is taken.
    fn new(l: f64, step: f64, f0: f64, f1: f64, lo: f64, hi: f64, see: f64, extra: Option<Hill>) -> Land {
        let mut best: Option<(f64, Land)> = None;
        for q in 0..7 {
            let mut a = Land::one(l, step, f0, f1, lo, hi, q as f64);
            if let Some(h) = &extra { a.hills.push(Hill { ..*h }) }
            let mut off = 0.0;
            for side in 0..2 {
                let mut n = 0.0;
                for i in 0..7 { for j in 0..8 { let v = a.at(see * (side as f64 + (i as f64 + 0.5) / 7.0) / 2.0, f1 - (f1 - f0) * 0.75 * (j as f64 + 0.3) / 8.0); if v < lo + 0.18 * (hi - lo) { n += 1.0 / 56.0 } } }
                off += (n - 0.56f64).abs();
            }
            if best.as_ref().is_none_or(|b| off < b.0 - 1e-9) { best = Some((off, a)) }
        }
        best.unwrap().1
    }
    fn one(l: f64, step: f64, f0: f64, f1: f64, lo: f64, hi: f64, seed: f64) -> Land {
        let mut d = Dice::at(l, f1, seed);
        let k = ((l / step / 2.0).round().max(2.0) * 2.0) as i64;
        let rows = ((f1 - f0) / 14.5).round().max(1.0);
        let h = (f1 - f0) / rows;
        let turn = d.random();
        let mut hills = vec![];
        for c in 0..k {
            for r in -1..=rows as i64 {
                let f = f0 + h * (r as f64 + 0.35 + 0.5 * (c % 2) as f64 + d.uniform(-0.14, 0.14));
                let t = (c as f64 + turn + d.uniform(-0.2, 0.2)) / k as f64;
                hills.push(Hill { t, f, rt: d.uniform(0.50, 0.66) / k as f64, rf: h * d.uniform(0.30, 0.42), lean: d.uniform(-0.35, 0.35) / k as f64 / h, k: d.uniform(0.85, 1.15) });
            }
        }
        Land { hills, lo, hi, calm: f0, soft: 1.8 / l }
    }
    /// how far the floor edge f reaches past the glass at t (a mean over a few metres, so that no edge has a kink)
    fn at(&self, t: f64, f: f64) -> f64 { (self.raw(t - self.soft, f) + self.raw(t, f) + self.raw(t + self.soft, f)) / 3.0 }
    fn raw(&self, t: f64, f: f64) -> f64 {
        let mut v = 0.0;
        for h in &self.hills {
            let b = (f - h.f) / h.rf;
            if b.abs() > 2.2 { continue }
            let mut a = (t - h.t - h.lean * (f - h.f)).rem_euclid(1.0);
            if a > 0.5 { a -= 1.0 }
            let a = a / h.rt;
            if a.abs() > 2.6 { continue }
            v += h.k * (-a * a - b * b).exp();
        }
        self.lo + (self.hi - self.lo) * smooth((v - 0.44) / 0.44) * smooth((f - self.calm + 1.0) / 4.0)
    }
    fn round(&self, t: &[f64], f: f64) -> Vec<f64> { t.iter().map(|t| self.at(*t, f)).collect() }
}

/// One slim body: its glass on every floor from f0 to f1 swells and narrows between two outlines.
struct Stem { r: R4, f0: i64, f1: i64, wave: f64, give: R4, dz: f64 }

struct B<'a> { m: &'a mut Mesh, w: f64, d: f64, fl: i64, fb: i64, hl: f64, top: f64, body: R4, g: f64, rad: f64, gr: u8, yard: Option<R4>, wide_foot: bool, shape: u8, info: Info }

impl B<'_> {
    /// metres of floor edge from bottom to top: the larger, the longer the straight pieces
    fn vast(&self) -> f64 { 2.0 * (self.w + self.d) * self.fl as f64 }
    fn step(&self) -> f64 { if self.vast() < 5000.0 { 1.55 } else { (self.vast() / if self.wide_foot { 3100.0 } else { 4600.0 }).max(2.0) } }
    fn ring(&self, r: R4, rad: f64) -> Ring { self.ring_as(r, rad, r, 5) }
    fn ring_as(&self, r: R4, rad: f64, m: R4, arc: usize) -> Ring {
        let mid = if self.vast() < 5000.0 { 1.9 } else { (self.vast() / if self.wide_foot { 3100.0 } else { 4600.0 }).max(2.35) };
        let (least, broad) = if self.vast() > 15000.0 { (4, 3.2) } else { (5, 2.4) };
        let round = |step: f64, least: usize| ((rad * PI / 2.0 / step) as usize + 1).max(least); // points in a corner
        let (step, arc) = self.m.pick((self.step(), round(self.step().min(broad), least)), (mid, round(mid.min(3.0f64.max(broad)), arc.min(least))), ((self.w.min(self.d) * 0.15).clamp(5.5, 7.0), if arc == 5 { 3.max((rad / 3.0) as usize) } else if rad > 6.0 { 3 } else { 2 }));
        Ring::like(r, rad, m, step, arc)
    }
    /// Balustrades up to here? On a vast tower the upper ones are left out, and the paint Floor makes up for their colour.
    fn glassy(&self, z: f64) -> bool { self.vast() < 9000.0 || z < if self.vast() < 15000.0 { 14.0 } else { 9.0 } * FL }
    /// the first floor edge: one tall storey of glass stays open between it and the canopy
    fn first(&self) -> i64 { ((self.hl / FL).ceil() as i64 + 1).min(self.fb) }
    /// the outline of a roof: the largest curve in the players' picture
    fn crown(&self, r: R4, rad: f64) -> Ring { if self.m.near() { let k = (self.step() * 0.62).max(0.95); Ring::like(r, rad, r, k, ((rad * PI / 2.0 / k) as usize).max(6)) } else if self.m.l == 2 { Ring::like(r, rad, r, 4.4, ((rad / 2.4) as usize).max(3)) } else { self.ring(r, rad) } }
    /// the outline of a canopy: close to the eye on the pavement, so with a finer curve
    fn curve(&self, r: R4, rad: f64) -> Ring { if self.m.near() { Ring::like(r, rad, r, 0.85, 9) } else { self.ring(r, rad) } }
    fn round(&self, r: R4) -> f64 { (wide(r).min(deep(r)) * 0.17).clamp(1.5, 4.5) }

    // ------------------------------------------------------------------ flat pieces
    fn flat(&mut self, mat: &str, q: &[V2], z: f64) { let p: Vec<V3> = q.iter().map(|p| at(*p, z)).collect(); self.m.poly_uv(mat, &p, q, [0.0; 2]) }
    /// a band between an outer and an inner outline, from height za to zb: seen from above
    fn band(&mut self, mat: &str, a: &[V2], b: &[V2], za: f64, zb: f64) {
        let n = a.len();
        for i in 0..n { let j = (i + 1) % n; self.m.quad_uv(mat, at(a[i], za), at(a[j], za), at(b[j], zb), at(b[i], zb), [a[i], a[j], b[j], b[i]], [0.0; 2]) }
    }
    /// glass round an outline; a straight side is one sheet
    fn glaze(&mut self, g: &Ring, o: f64, z0: f64, z1: f64, clip: &[Vec<V2>]) {
        let n = g.len();
        let same = |i: usize, j: usize| (g.n[i][0] - g.n[j][0]).abs() + (g.n[i][1] - g.n[j][1]).abs() < 1e-9;
        let mut i = 0;
        while i < n {
            let mut j = i + 1;
            while j < n && same(i, j) { j += 1 }
            let k = j % n;
            let (a, b) = (g.out(i, o), g.out(k, o));
            let hid = |p: V2| clip.iter().any(|c| inside(p, c));
            if clip.is_empty() || !(hid(a) && hid(b) && hid(lerp2(a, b, 0.5))) {
                let (u0, u1) = (g.t[i] * g.l, if j == n { g.l } else { g.t[j] * g.l });
                self.m.quad_uv("Glass", at(a, z0), at(b, z0), at(b, z1), at(a, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [g.l, self.top]);
            }
            i = j;
        }
    }
    /// One floor edge: pale rim, deck, soffit, and where it reaches far enough a rail. Off: how far past the glass.
    #[allow(clippy::too_many_arguments)]
    fn slab(&mut self, g: &Ring, off: &[f64], z: f64, h: f64, rail: bool, tuck: f64, clip: &[Vec<V2>]) {
        let n = g.len();
        let out = g.wave(off);
        let rim = 0.35;
        let more = if h > 0.6 { 2 } else { 1 };
        let hid: Vec<bool> = out.iter().map(|p| clip.iter().any(|c| inside(*p, c))).collect();
        for i in 0..n {
            let j = (i + 1) % n;
            // where two edges cross, both decks run on a little lower, or a gap would open between the two
            if self.m.l < 2 && (hid[i] || hid[j]) && !(n - more..=n + 1 + more).all(|k| hid[(i + k) % n]) {
                let q = [g.out(i, off[i] - 0.03), g.out(j, off[j] - 0.03), g.out(j, -tuck), g.out(i, -tuck)];
                self.m.quad(if h > 0.6 { "Terrace" } else { "Deck" }, at(q[0], z - 0.17), at(q[1], z - 0.17), at(q[2], z - 0.17), at(q[3], z - 0.17));
                if self.m.near() { self.m.quad("Soffit", at(q[3], z - h + 0.02), at(q[2], z - h + 0.02), at(q[1], z - h + 0.02), at(q[0], z - h + 0.02)) }
            }
            if hid[i] && hid[j] { continue }
            // where it runs into a neighbour it stops at the neighbour's edge
            let (mut t0, mut t1) = (0.0, 1.0);
            if hid[i] != hid[j] {
                let (mut x, mut y) = (0.0, 1.0);
                for _ in 0..7 { let k = (x + y) / 2.0; if clip.iter().any(|c| inside(lerp2(out[i], out[j], k), c)) == hid[i] { x = k } else { y = k } }
                if hid[i] { t0 = x } else { t1 = y }
            }
            let line = |k: f64| -> [V2; 4] { [out[i], g.out(i, off[i] - off[i].min(rim)), g.out(i, -tuck), g.out(i, off[i] - off[i].min(rim) + 0.03)].iter().zip([out[j], g.out(j, off[j] - off[j].min(rim)), g.out(j, -tuck), g.out(j, off[j] - off[j].min(rim) + 0.03)]).map(|(a, b)| lerp2(*a, b, k)).collect::<Vec<_>>().try_into().unwrap() };
            let (a, b) = (line(t0), line(t1));
            let round = !self.m.near() && h < 0.6; // (further off edge and rim are one leaning lip)
            // the edge of a roof stands up as a kerb, its paving is lighter than a balcony's
            let (up, floor) = if h > 0.6 { (0.45, "Terrace") } else { (0.0, if self.m.near() && self.glassy(z) { "Deck" } else { "Floor" }) };
            if round { self.m.quad("Brow", at(a[0], z - h), at(b[0], z - h), at(b[1], z), at(a[1], z)) } else { self.m.quad("Edge", at(a[0], z - h), at(b[0], z - h), at(b[0], z + up), at(a[0], z + up)) }
            if tuck > 0.0 || off[i].max(off[j]) > rim + 0.15 {
                if !round { self.m.quad("Rim", at(a[0], z + up), at(b[0], z + up), at(b[1], z + up), at(a[1], z + up)) }
                if up > 0.0 { self.m.quad("Rim", at(b[1], z), at(a[1], z), at(a[1], z + up), at(b[1], z + up)) }
                self.m.quad(floor, at(a[1], z), at(b[1], z), at(b[2], z), at(a[2], z));
            } else if !round { self.m.quad("Rim", at(a[0], z), at(b[0], z), at(b[2], z), at(a[2], z)) }
            // the cut end of a kerb
            if up > 0.0 && self.m.mid() && hid[i] != hid[j] {
                let e = if hid[i] { a } else { b };
                for (p, q) in [(e[0], e[1]), (e[1], e[0])] { self.m.quad("Rim", at(p, z), at(q, z), at(q, z + up), at(p, z + up)) }
            }
            if self.m.near() { self.m.quad("Soffit", at(a[2], z - h), at(b[2], z - h), at(b[0], z - h), at(a[0], z - h)) }
            // (at the middle level the face of the glass alone, where it stands before a broad balcony)
            if rail && self.m.l == 1 && self.glassy(z) && off[i].max(off[j]) > 0.8 { let tall = |o: f64| 1.05 * smooth((o - 0.42) / 0.5); self.m.quad("Panel", at(a[3], z), at(b[3], z), at(b[3], z + tall(off[j])), at(a[3], z + tall(off[i])));
                // (on a slender tower its back shows as well)
                if self.w.min(self.d) < 18.0 { self.m.quad("Panel", at(b[3], z), at(a[3], z), at(a[3], z + tall(off[i])), at(b[3], z + tall(off[j]))) }
            }
            if rail && self.m.near() && self.glassy(z) && off[i].max(off[j]) > 0.5 { let tall = |o: f64| 1.05 * smooth((o - 0.42) / 0.5) + 0.02; self.rail(a[3], b[3], z, tall(lerp(off[i], off[j], t0)), tall(lerp(off[i], off[j], t1)), self.vast() > 5000.0 && z > 20.0 * FL) }
        }
    }
    /// FAR LEVEL. A closed skin takes the place of glass, decks and soffits: leaning faces three or four floors high in the
    /// average colour of what is seen there, dark where the slabs draw back, pale where they reach out (the paints Far0 to
    /// Far5). Before it stands one pale lip for every floor edge, with as few corners as `most` triangles allow.
    /// `line(f, o)`: the outline o past the glass of floor f; `off(f)`: how far its edge reaches; `cut(f)`: neighbours that
    /// hide it; `bend`: how much the glass itself swells between two rows.
    #[allow(clippy::too_many_arguments)]
    fn skin(&mut self, f0: i64, f1: i64, most: f64, dz: f64, bend: f64, ledge: &dyn Fn(i64) -> f64, line: &dyn Fn(i64, &[f64]) -> Vec<V2>, off: &dyn Fn(i64) -> Vec<f64>, cut: &dyn Fn(i64, f64) -> Vec<Vec<V2>>) {
        const TONE: [&str; 6] = ["Far0", "Far1", "Far2", "Far3", "Far4", "Far5"];
        if f1 <= f0 { return }
        let z = |f: usize| (f0 + f as i64) as f64 * FL - dz;
        let reach: Vec<Vec<f64>> = (f0..=f1).map(off).collect();
        let edge: Vec<Vec<V2>> = (f0..=f1).zip(&reach).map(|(f, o)| line(f, o)).collect();
        let hide = |d: f64| -> Vec<Vec<bool>> { (f0..=f1).zip(&edge).map(|(f, p)| { let c = cut(f, d); p.iter().map(|p| c.iter().any(|c| inside(*p, c))).collect() }).collect() };
        let (hid, deep) = (hide(0.0), if bend > 0.0 { hide(1.3 + bend) } else { vec![vec![false; edge[0].len()]; edge.len()] });
        let (m, last) = (edge[0].len(), (f1 - f0) as usize);
        let gone = |f: usize, a: usize, b: usize| (a..=b).all(|t| hid[f][t % m]);
        // the lips: the sides that never see the sun need fewer corners
        let shade = |a: V2, b: V2| (b[1] - a[1]) * 0.38 - (b[0] - a[0]) * 0.58 > 0.0;
        let mut lips: Vec<(usize, usize, usize, V2, V2)> = vec![];
        let mut low = reach.clone(); // how far the lip lies past the glass at every corner, kept or not
        for tol in [0.11, 0.16, 0.22, 0.3, 0.4, 0.55, 0.75, 1.0, 1.3] {
            lips.clear();
            for (f, p) in edge[..last].iter().enumerate() {
                if f == 0 && bend > 0.0 { continue } // (a stem stands on the canopy without one)
                let k = corners(p, tol, &shade);
                let n = k.len();
                // a kept corner moves out by what the pieces beside it cut off
                let out: Vec<V2> = (0..n).map(|i| {
                    let (a, b) = (k[i], if i + 1 < n { k[i + 1] } else { k[0] + m });
                    let (s, e) = (p[a], p[b % m]);
                    let l = (e[0] - s[0]).hypot(e[1] - s[1]).max(1e-9);
                    let r = [(e[1] - s[1]) / l, (s[0] - e[0]) / l];
                    let cut = (a + 1..b).map(|t| (p[t % m][0] - s[0]) * r[0] + (p[t % m][1] - s[1]) * r[1]).sum::<f64>() / (b - a) as f64;
                    [r[0] * cut, r[1] * cut]
                }).collect();
                let shift = |i: usize| { let (a, b) = (out[(i + n - 1) % n], out[i % n]); [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0] };
                for i in 0..n {
                    let (a, b) = (k[i], if i + 1 < n { k[i + 1] } else { k[0] + m });
                    let (s, e, u, v) = (p[a], p[b % m], shift(i), shift(i + 1));
                    let (s, e) = ([s[0] + u[0], s[1] + u[1]], [e[0] + v[0], e[1] + v[1]]);
                    let l = (e[0] - s[0]).hypot(e[1] - s[1]).max(1e-9);
                    for t in a..b { let q = p[t % m]; low[f][t % m] = reach[f][t % m] - ((q[0] - s[0]) * (e[1] - s[1]) - (q[1] - s[1]) * (e[0] - s[0])) / l }
                }
                for i in 0..n { let (a, b) = (k[i], if i + 1 < n { k[i + 1] } else { k[0] + m }); if !gone(f, a, b) { lips.push((f, a, b % m, shift(i), shift(i + 1))) } }
            }
            if 2.0 * lips.len() as f64 <= most { break }
        }
        let inner: Vec<Vec<V2>> = (0..last).map(|f| line(f0 + f as i64, &reach[f].iter().map(|o| o - 0.42 - 0.6 * ledge(f0 + f as i64) - 0.18 * (o - 0.5).max(0.0)).collect::<Vec<_>>())).collect();
        // (a rounder body turns more of each edge away from the sun)
        let lip = if self.shape == 1 { "Lip" } else { "Lip2" };
        for (f, a, b, u, v) in lips { let (p, q) = (&edge[f], &inner[f]); let mv = |p: V2, u: V2| [p[0] + u[0], p[1] + u[1]]; self.m.quad(lip, at(mv(p[a], u), z(f) - 0.5), at(mv(p[b], v), z(f) - 0.5), at(mv(q[b], v), z(f)), at(mv(q[a], u), z(f))) }
        // the skin behind keeps clear of every lip near it
        let n = (last as f64 / if last > 38 { 4.0 } else if self.fl < 22 { 2.0 } else { 3.0 }).ceil() as usize;
        let row = |i: usize| ro(last as f64 * i as f64 / n as f64) as usize;
        let near: Vec<Vec<V2>> = (0..=n).map(|i| {
            let r = row(i);
            let o: Vec<f64> = (0..m).map(|k| (r.saturating_sub(1)..=(r + 1).min(last)).flat_map(|f| (m - 1..=m + 1).map(move |d| (f, d))).map(|(f, d)| low[f][(k + d) % m]).fold(9.0, f64::min) - 0.3 - bend).collect();
            line(f0 + r as i64, &o)
        }).collect();
        let wide = m.div_ceil(26).max(2);
        for i in 0..n {
            let (a, b, foot) = (row(i), row(i + 1), if i == 0 { 0.5 } else { 0.0 });
            for k in (0..m).step_by(wide) {
                let j = (k + wide).min(m);
                if (k..=j).all(|t| deep[a][t % m] && deep[b][t % m]) { continue }
                let mean = (a..=b).map(|f| (reach[f][k] + reach[f][(k + 1) % m] + reach[f][j % m]) / 3.0).sum::<f64>() / (b - a + 1) as f64;
                let turn = { let (a, b) = (edge[a][k], edge[a][j % m]); let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-9); ((b[1] - a[1]) * 0.38 - (b[0] - a[0]) * 0.58) / l / 0.69 };
                let v = (((mean + 0.3 * (a..=b).map(|f| ledge(f0 + f as i64)).sum::<f64>() / (b - a + 1) as f64 + 0.4 * turn - 0.35) / 3.1).clamp(0.0, 1.0) * 5.0).round() as usize;
                let (p, q, j) = (&near[i], &near[i + 1], j % m);
                self.m.quad(TONE[v], at(p[k], z(a) - foot), at(p[j], z(a) - foot), at(q[j], z(b)), at(q[k], z(b)));
            }
        }
    }
    /// triangles for the floor edges of the far level, a floor: more on a tall and on a broad tower
    fn lean(&self) -> f64 {
        let slim = self.w.max(self.d) / self.w.min(self.d);
        (33.0 + 0.41 * (self.fl - 29) as f64).clamp(32.0, 54.0).max(880.0 / (self.fl - 4) as f64) * ((self.w + self.d) / 80.0).clamp(1.0, 1.45) * (1.0 + 0.65 * (slim - 1.6).clamp(0.0, 1.0))
    }
    /// an outline for the far skin: more corners than the far level's own, of which only the telling ones are kept
    fn fine(&self, r: R4, rad: f64, m: R4) -> Ring { Ring::like(r, rad, m, self.step(), 5) }
    /// a piece of balustrade from a to b: a glass panel, ha and hb high (`light`: a sheet without thickness). Drawn only close up.
    fn rail(&mut self, a: V2, b: V2, z: f64, ha: f64, hb: f64, light: bool) {
        self.m.close_up(|m| {
            let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-6);
            let t = if light { 0.0 } else { 0.035 };
            let o = [(b[1] - a[1]) / l * t, -(b[0] - a[0]) / l * t];
            let (p, q) = (|k: f64, z: f64| [a[0] + o[0] * k, a[1] + o[1] * k, z], |k: f64, z: f64| [b[0] + o[0] * k, b[1] + o[1] * k, z]);
            m.quad("Panel", p(1.0, z), q(1.0, z), q(1.0, z + hb), p(1.0, z + ha));
            m.quad("Panel", q(-1.0, z), p(-1.0, z), p(-1.0, z + ha), q(-1.0, z + hb));
            if light { return }
            m.quad("Panel", p(1.0, z + ha), q(1.0, z + hb), q(-1.0, z + hb), p(-1.0, z + ha));
        });
    }
    /// a round post
    fn post(&mut self, mat: &str, p: V2, r: f64, z0: f64, z1: f64, n: usize) {
        let n = self.m.pick(n, 5, 4);
        self.m.prism(mat, &ngon(p[0], p[1], r, n, 0.5), z0, z1, None, None);
    }

    // ------------------------------------------------------------------ planting and water
    /// a rounded lump of leaves: rings of (radius, height)
    #[allow(clippy::too_many_arguments)]
    fn blob(&mut self, dice: &mut Dice, mat: &str, x: f64, y: f64, z: f64, r: f64, h: f64, n: usize, pr: &[V2]) {
        let rings: Vec<Vec<V3>> = pr.iter().enumerate().map(|(k, q)| (0..n).map(|i| {
            let t = 2.0 * PI * i as f64 / n as f64 + k as f64 * 0.45;
            [x + t.cos() * r * q[0] * (0.84 + 0.3 * dice.random()), y + t.sin() * r * q[0] * (0.84 + 0.3 * dice.random()), z + q[1] * h]
        }).collect()).collect();
        for w in rings.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, w[0][i], w[0][j], w[1][j], w[1][i]) } }
        self.m.poly(mat, &rings[rings.len() - 1]);
        let under: Vec<V3> = rings[0].iter().rev().copied().collect();
        if pr[0][1] < 0.0 { self.m.poly(mat, &under) }
    }
    fn tree(&mut self, x: f64, y: f64, z: f64, h: f64, r: f64) {
        const CROWN: [V2; 5] = [[0.35, -1.0], [0.92, -0.5], [1.0, 0.1], [0.62, 0.72], [0.15, 1.0]];
        let mut d = Dice::at(x, y, z);
        let h = h * (0.92 + 0.16 * d.random());
        let a = d.random() * 6.28;
        let (c, q) = (a.cos(), a.sin());
        let mat = if d.random() < 0.4 { "Leaf" } else { "Green" };
        if self.m.l > 0 {
            if self.m.l == 1 { self.m.bx("Bark", x - 0.11, y - 0.11, z, x + 0.11, y + 0.11, z + h * 0.62, "bt") }
            if self.m.l == 2 && r < 1.0 { return }
            let pr: &[V2] = self.m.pick(&[], &[[0.5, -1.0], [1.05, -0.1], [0.45, 0.9]], &[[0.8, -0.9], [0.8, 0.7]]);
            return self.blob(&mut d, mat, x, y, z + h - r * 1.05, r * 1.02, r * 1.05, self.m.pick(5, 5, 4), pr);
        }
        self.m.bx("Bark", x - 0.09, y - 0.09, z, x + 0.09, y + 0.09, z + h * 0.62, "bt");
        self.blob(&mut d, mat, x + c * r * 0.25, y + q * r * 0.25, z + h - r * 0.8, r * 0.88, r * 0.82, 7, &CROWN);
        self.blob(&mut d, mat, x - c * r * 0.5, y - q * r * 0.5, z + h - r * 1.3, r * 0.72, r * 0.62, 7, &CROWN);
        if r > 1.2 { self.blob(&mut d, if mat == "Leaf" { "Green" } else { "Leaf" }, x - q * r * 0.6, y + c * r * 0.6, z + h - r * 1.5, r * 0.55, r * 0.5, 6, &CROWN) }
    }
    /// A long soft bed between two lines, `a` outside and `b` inside (points in pairs), shrubs of about h metres.
    fn bed(&mut self, a: &[V2], b: &[V2], z: f64, h: f64, closed: bool) {
        let n = a.len();
        let near = self.m.near();
        let sect: &[V2] = if near { &[[0.0, 0.0], [0.10, 0.66], [0.38, 1.0], [0.70, 0.90], [0.93, 0.5], [1.0, 0.0]] } else { &[[0.0, 0.0], [0.24, 0.95], [0.76, 0.9], [1.0, 0.0]] };
        let row: Vec<Vec<V3>> = (0..n).map(|i| {
            let mut d = Dice::at(a[i][0], a[i][1], z);
            let (p, q) = (d.uniform(0.78, 1.08) * h, d.uniform(0.78, 1.08) * h);
            // thin tips of a bed are low as well
            let k = ((b[i][0] - a[i][0]).hypot(b[i][1] - a[i][1]) / 0.7).min(1.0);
            sect.iter().map(|s| at(lerp2(a[i], b[i], s[0]), z + s[1] * (p + (q - p) * s[0]) * k)).collect()
        }).collect();
        let mat = if Dice::at(z.round(), h, 7.0).random() < 0.36 { "Leaf" } else { "Green" };
        for i in 0..if closed { n } else { n - 1 } {
            let j = (i + 1) % n;
            if self.m.l == 2 { self.m.quad(mat, row[i][1], row[j][1], row[j][2], row[i][2]); self.m.quad(mat, row[i][0], row[j][0], row[j][1], row[i][1]); continue }
            for k in 0..sect.len() - 1 { self.m.quad(mat, row[i][k], row[j][k], row[j][k + 1], row[i][k + 1]) }
        }
        if !closed { for (r, back) in [(&row[0], false), (&row[n - 1], true)] { let q: Vec<V3> = if back { r.iter().rev().copied().collect() } else { r.to_vec() }; self.m.poly(mat, &q) } }
    }
    /// a pool in a pale raised rim
    fn pool(&mut self, x: f64, y: f64, rx: f64, ry: f64, bend: f64, z: f64) {
        let q = pond(x, y, rx, ry, bend, self.m.pick(26, 14, 9));
        let i = shrink(&q, 0.4);
        if self.m.mid() { self.m.prism("Edge", &q, z, z + 0.32, None, None) }
        self.band("Rim", &q, &i, z + 0.32, z + 0.32);
        if self.m.near() { let u: Vec<V2> = i.iter().rev().copied().collect(); self.m.prism("Rim", &u, z + 0.2, z + 0.32, None, None) }
        self.flat("Water", &i, z + self.m.pick(0.21, 0.21, 0.32));
    }
    /// a lawn with a pale kerb
    fn lawn(&mut self, x: f64, y: f64, rx: f64, ry: f64, bend: f64, z: f64) {
        let q = pond(x, y, rx, ry, bend, self.m.pick(22, 12, 8));
        let i = shrink(&q, 0.22);
        if self.m.near() { self.m.prism("Edge", &q, z, z + 0.2, None, None); self.band("Rim", &q, &i, z + 0.2, z + 0.2) }
        self.flat("Lawn", if self.m.near() { &i } else { &q }, z + 0.2);
    }
    fn lounger(&mut self, x: f64, y: f64, z: f64, a: f64) {
        self.m.close_up(|m| {
            let (u, v) = ([a.cos(), a.sin(), 0.0], [-a.sin(), a.cos(), 0.0]);
            m.obox("Cloth", [x, y, z + 0.28], u, v, [0.0, 0.0, 1.0], 1.4, 0.62, 0.12, "b");
            m.obox("Cloth", [x + u[0] * 0.85, y + u[1] * 0.85, z + 0.34], u, v, [0.0, 0.0, 1.0], 0.55, 0.62, 0.30, "b");
            m.obox("Wood", [x, y, z], u, v, [0.0, 0.0, 1.0], 1.1, 0.4, 0.28, "bt");
        });
    }

    // ------------------------------------------------------------------ roofs
    /// The edge of a roof: the last wave with its rail, and a bed that fills the hills and goes `broad` metres in from the
    /// glass below. `cut`: neighbours the edge stops at; `clip`: what the bed keeps clear of.
    #[allow(clippy::too_many_arguments)]
    fn brim(&mut self, g: &Ring, off: &[f64], z: f64, broad: f64, cut: &[Vec<V2>], clip: &[Vec<V2>]) {
        self.slab(g, off, z, 0.62, false, 0.7, cut);
        self.flat("Terrace", &g.p, z);
        // long crescents of planting fill the hills; where the wave draws back the paving runs to the kerb
        let n = g.len();
        let (lo, hi) = off.iter().fold((9.0f64, 0.0f64), |a, o| (a.0.min(*o), a.1.max(*o)));
        let turn = Dice::at(g.l, z, 1.0).random();
        let full: Vec<f64> = (0..n).map(|i| if hi - lo > 0.7 { smooth(((off[i] - lo) / (hi - lo) - 0.22) / 0.3) } else { smooth(0.5 + 1.1 * (2.0 * PI * (2.0 * g.t[i] + turn)).sin()) }).collect();
        let free: Vec<bool> = (0..n).map(|i| { let p = g.out(i, off[i] - 0.4); full[i] > 0.06 && !clip.iter().any(|c| inside(p, c)) }).collect();
        let a: Vec<V2> = (0..n).map(|i| g.out(i, off[i] - 0.42)).collect();
        let b: Vec<V2> = (0..n).map(|i| g.out(i, off[i] - 0.42 - (off[i] - 0.42 + broad).max(0.8) * full[i])).collect();
        if free.iter().all(|f| *f) { return self.bed(&a, &b, z, 0.95, true) }
        // only where no taller neighbour stands
        let start = (0..n).find(|i| !free[*i]).unwrap_or(0);
        let mut run = (vec![], vec![]);
        for k in 0..=n {
            let i = (start + k) % n;
            if free[i] && k < n { run.0.push(a[i]); run.1.push(b[i]); continue }
            let l = run.0.len();
            for (e, t) in [(0, 0.12), (1, 0.6)] { if l > 2 * e + 1 { for q in [e, l - 1 - e] { run.1[q] = lerp2(run.0[q], run.1[q], t) } } }
            if run.0.len() > 1 { self.bed(&run.0, &run.1, z, 0.95, false) }
            run = (vec![], vec![]);
        }
    }
    /// The machines of the house: round cooling towers behind a rippled screen, a little cousin of the tower itself.
    fn works(&mut self, r: R4, z: f64, floors: usize) {
        let g = self.ring(r, wide(r).min(deep(r)) * 0.46);
        let h = 0.95 * floors as f64;
        if self.m.l == 2 { self.m.prism("Lip", &g.grow(0.3), z, z + h, None, None); self.flat("Dark", &g.grow(0.3), z + h - 0.6); self.band("Rim", &g.grow(0.3), &g.grow(-0.15), z + h, z + h); let b: Vec<V2> = g.grow(0.3).into_iter().rev().collect(); return self.m.prism("Edge", &b, z + h - 0.6, z + h, None, None) }
        self.m.prism("Screen", &g.p, z, z + h, None, None);
        let back: Vec<V2> = g.p.iter().rev().copied().collect();
        self.m.prism("Screen", &back, z + h - 1.3, z + h, None, None);
        self.flat("Dark", &g.p, z + h - 1.3);
        let k = 2.0 * PI * ro(g.l / 9.0).max(2) as f64;
        for i in 1..=floors {
            let zz = z + h * i as f64 / floors as f64;
            let off: Vec<f64> = g.t.iter().map(|t| 0.34 + 0.2 * (t * k + i as f64 * 0.7).sin()).collect();
            let out = g.wave(&off);
            self.m.prism("Edge", &out, zz - 0.26, zz, None, None);
            let inn = g.grow(if i == floors { -0.12 } else { 0.0 });
            self.band("Rim", &out, &inn, zz, zz);
            if i == floors && self.m.near() { let u: Vec<V2> = inn.iter().rev().copied().collect(); self.m.prism("Rim", &u, zz - 0.3, zz, None, None) }
        }
        // two or three of them in a row along the longer side
        let (lx, ly) = (wide(r), deep(r));
        let (long, short) = (lx.max(ly), lx.min(ly));
        let c = (short * 0.5 - 0.75).min(1.7).max(if short > 1.7 { 0.5 } else { 0.0 });
        if c < 0.5 { return }
        let n = ((long - 1.4) / (2.0 * c + 0.7)).floor().clamp(1.0, 3.0) as usize;
        for i in 0..n {
            let t = (i as f64 - (n as f64 - 1.0) / 2.0) * (2.0 * c + 0.6);
            let (x, y) = if lx >= ly { ((r[0] + r[2]) / 2.0 + t, (r[1] + r[3]) / 2.0) } else { ((r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0 + t) };
            let k = self.m.pick(14, 8, 6);
            let (o, q) = (ngon(x, y, c, k, 0.5), ngon(x, y, c * 0.8, k, 0.5));
            let (za, zb) = (z + h - 1.3, z + h - 0.35);
            self.m.prism("Metal", &o, za, zb, None, None);
            self.band("Metal", &o, &q, zb, zb);
            self.flat("Dark", &q, zb - 0.02);
            self.m.close_up(|m| for a in [0.0f64, 1.05, 2.1] { m.obox("Fan", [x, y, zb], [a.cos(), a.sin(), 0.0], [-a.sin(), a.cos(), 0.0], [0.0, 0.0, 1.0], c * 1.6, 0.22, 0.05, "b") });
        }
    }
    /// The main roof on the glass outline r: a pool towards the sun and the street corner, the machines at the back, and
    /// between them a free tray, or on a small roof a lawn under trees.
    fn deck(&mut self, r: R4, rad: f64, z: f64, storeys: usize) {
        let q = inset(r, 0.35);
        let along_y = deep(q) >= wide(q);
        let (l, c) = if along_y { (deep(q), wide(q)) } else { (wide(q), deep(q)) };
        // v runs from the front (south, or east) to the back, u across
        let zone = |v0: f64, v1: f64, e: f64| -> R4 { if along_y { [q[0] + e, q[1] + v0, q[2] - e, q[1] + v1] } else { [q[2] - v1, q[1] + e, q[2] - v0, q[3] - e] } };
        let back = cl(l * 0.24, 3.4, 8.5);
        let mut front = cl(l * 0.27, 4.6, 9.5).max(rad * 0.8);
        if l - back - front < 4.1 { front = l - back - 0.5 }
        let e = cl(c * 0.09, 0.7, 2.2);
        let e = e.max((c - 17.0) / 2.0).max(rad * 0.4);
        self.works(zone(l - back - 0.2, l - 0.6, e), z, storeys);
        if e > 7.0 { for s in [0.0, 1.0] {
            let v = l - 0.8 - back / 2.0;
            let (x, y) = { let b = zone(v, v, if s == 0.0 { 0.9 } else { e }); let c = zone(v, v, if s == 0.0 { e } else { 0.9 }); if s == 0.0 { ((b[0] + c[0]) / 2.0, (b[1] + c[1]) / 2.0) } else { ((b[2] + c[2]) / 2.0, (b[3] + c[3]) / 2.0) } };
            let (a, b) = ((e - 2.2) / 2.0, back * 0.40);
            if along_y { self.lawn(x, y, a, b, 0.3, z) } else { self.lawn(x, y, b, a, 0.0, z) }
            for k in [-0.45, 0.4] { let (x, y) = if along_y { (x + a * k, y + b * 0.2 * k) } else { (x + b * 0.2 * k, y + a * k) }; self.tree(x, y, z + 0.2, 4.6, 1.7) }
        } }
        let mid = l - back - front - 1.1;
        let t = zone(front, front + mid, 0.55);
        if wide(t) >= 9.0 && deep(t) >= 9.0 { self.info.trays.push(Tray { x0: t[0], y0: t[1], x1: t[2], y1: t[3], z: z + 0.02 }); }
        else if mid > 3.0 {
            let (x, y) = ((t[0] + t[2]) / 2.0, (t[1] + t[3]) / 2.0);
            self.lawn(x, y, wide(t) * 0.44, deep(t) * 0.42, 0.5, z);
            let k = wide(t).max(deep(t)) * 0.24;
            for s in [-1.0, 1.0] { let (a, b) = if wide(t) > deep(t) { (x + s * k, y + 0.4 * s) } else { (x + 0.4 * s, y + s * k) }; self.tree(a, b, z + 0.2, 3.8, 1.35) }
        }
        self.sun(zone(0.1, front - 0.4, rad * 0.3), z);
    }
    /// A pool on a timber deck, and where there is room a row of chairs behind it and trees at its ends.
    fn sun(&mut self, r: R4, z: f64) {
        let (lx, ly) = (wide(r), deep(r));
        let (x, y, long, short) = ((r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0, lx.max(ly), lx.min(ly));
        let chairs = short > 5.4;
        let half = ((short - 1.5 - if chairs { 2.2 } else { 0.0 }) / 2.0).min(3.2);
        let len = cl(long * 0.5 - 1.3 - short * 0.06, half, 4.0 + 1.9 * half);
        if half < 0.85 && short < 2.8 { return }
        if half < 0.85 || long < 4.0 { return self.lawn(x, y, lx * 0.44, ly * 0.44, 0.0, z) }
        // the pool lies to the front (south or east), the chairs behind it
        let used = 2.0 * half + 1.5 + if chairs { 2.2 } else { 0.0 };
        let c = 0.75 + half + (short - used) * 0.3;
        let w = [len + 1.5, half + 0.75, half + 0.75 + if chairs { 2.2 } else { 0.0 }];
        let p = if lx > ly { [x, r[1] + c] } else { [r[2] - c, y] };
        let g = self.ring(if lx > ly { [x - w[0], p[1] - w[1], x + w[0], p[1] + w[2]] } else { [p[0] - w[2], y - w[0], p[0] + w[1], y + w[0]] }, w[1] + w[2]);
        self.flat("Wood", &g.p, z + 0.03);
        if lx > ly { self.pool(p[0], p[1], len, half, 0.7, z + 0.03) } else { self.pool(p[0], p[1], half, len, 0.0, z + 0.03) }
        if chairs {
            let n = ((2.0 * len - 1.0) / 2.2).floor().clamp(0.0, 7.0) as i64;
            for i in 0..n { let t = (i as f64 - (n - 1) as f64 / 2.0) * 2.2; if lx > ly { self.lounger(x + t, p[1] + half + 1.3, z + 0.03, PI / 2.0) } else { self.lounger(p[0] - half - 1.3, y + t, z + 0.03, PI) } }
        }
        let spare = long / 2.0 - w[0] - 0.4;
        if spare > 2.4 { for s in [-1.0, 1.0] {
            let (k, a) = (s * (w[0] + 0.3 + spare / 2.0), (spare / 2.0).min(3.6));
            let q = if lx > ly { [x + k, y] } else { [x, y + k] };
            self.lawn(q[0], q[1], if lx > ly { a } else { short * 0.32 }, if lx > ly { short * 0.32 } else { a }, 0.0, z);
            self.tree(q[0], q[1], z + 0.2, 4.4, cl(a * 0.7, 1.0, 1.8));
        } }
    }

    // ------------------------------------------------------------------ shape 1
    fn hills(&mut self) {
        let r = inset(self.body, self.g);
        let g = self.ring(r, self.rad);
        let (lx, ly) = (wide(r), deep(r));
        let front = if ly >= lx { lx / 2.0 } else { lx + ly / 2.0 } / g.l;
        let last = Hill { t: front, f: self.fl as f64 + 1.5, rt: 5.5 / g.l, rf: 5.0, lean: 0.0, k: 1.1 };
        let step = 9.6 + cl((lx.min(ly) - 18.0) * 0.2, -1.4, 4.0);
        let land = Land::new(g.l, step, self.fb as f64, self.fl as f64, 0.4, self.g + 0.3, (lx + ly) / g.l, Some(last));
        let far = self.m.l == 2;
        self.glaze(&g, 0.0, self.hl - 0.3, if far { self.first() as f64 * FL } else { self.top }, &[]);
        // a tall one has a garden in the sky: one slab is left out, and planting stands in the gap
        let sky = if self.fl >= 44 { ro(self.fl as f64 * 0.62) } else { -9 };
        let reach = self.g * 0.62;
        let wave = |f: i64| -> Vec<f64> { let mut o = land.round(&g.t, f as f64); if f == sky || f == sky + 2 { for o in o.iter_mut() { *o = o.max(reach) } } o };
        let f0 = self.first();
        for f in f0..self.fl {
            if f == sky + 1 || (far && f != sky) { continue }
            let off = wave(f);
            if !far { self.slab(&g, &off, f as f64 * FL, 0.5, true, 0.0, &[]) }
            if f == sky { if far { self.m.prism("Edge", &g.wave(&off), f as f64 * FL - 0.5, f as f64 * FL, None, None) } let (a, b) = (g.wave(&off.iter().map(|o| o - 0.42).collect::<Vec<_>>()), g.grow(0.35)); self.bed(&a, &b, f as f64 * FL, 1.3, true) }
        }
        if far {
            let h = self.fine(r, self.rad, r);
            let wave = |f: i64| -> Vec<f64> { let mut o = land.round(&h.t, f as f64); if f == sky || f == sky + 2 { for o in o.iter_mut() { *o = o.max(reach) } } o };
            let line = |_: i64, o: &[f64]| h.wave(o);
            if sky > 0 {
                self.skin(f0, sky, 1.12 * self.lean() * (sky - f0) as f64, 0.0, 0.0, &|_| 0.0, &line, &wave, &|_, _| vec![]);
                self.glaze(&g, 0.0, sky as f64 * FL, (sky + 2) as f64 * FL, &[]);
                self.skin(sky + 2, self.fl, 1.12 * self.lean() * (self.fl - sky - 2) as f64, 0.0, 0.0, &|_| 0.0, &line, &wave, &|_, _| vec![])
            } else { self.skin(f0, self.fl, 1.12 * self.lean() * (self.fl - f0) as f64, 0.0, 0.0, &|_| 0.0, &line, &wave, &|_, _| vec![]) }
        }
        self.info.area += g.area * self.fl as f64;
        let g = self.crown(r, self.rad);
        let off = land.round(&g.t, self.fl as f64);
        self.brim(&g, &off, self.top, -0.1, &[], &[]);
        self.shell(&g, &off, lx, ly);
        self.deck(r, self.rad, self.top, 3);
    }

    /// The last wave breaks over the roof: at the back the kerb swells into a pale shell round the machines.
    fn shell(&mut self, g: &Ring, off: &[f64], lx: f64, ly: f64) {
        let high = cl(lx.min(ly) * 0.26, 2.9, 6.4);
        let back = if ly >= lx { [0.0, 1.0] } else { [-1.0, 0.0] };
        let c = [(self.body[0] + self.body[2]) / 2.0, (self.body[1] + self.body[3]) / 2.0];
        let half = lx.max(ly) / 2.0;
        let up: Vec<f64> = g.p.iter().map(|p| 0.45 + (high - 0.45) * smooth((((p[0] - c[0]) * back[0] + (p[1] - c[1]) * back[1]) / half - 0.05) / 0.85)).collect();
        let (z, n) = (self.top, g.len());
        let line = |k: f64| -> Vec<V2> { g.wave(&off.iter().map(|o| o - k).collect::<Vec<_>>()) };
        let (a, b, c) = (line(0.0), line(0.35), line(0.28));
        for i in 0..n {
            let j = (i + 1) % n;
            if up[i].max(up[j]) < 0.47 { continue }
            // outside it is one more floor edge that climbs, over a wall in its shadow
            let low = |k: usize| (up[k] - 0.62).max(0.45);
            self.m.quad("Edge", at(a[i], z + low(i)), at(a[j], z + low(j)), at(a[j], z + up[j]), at(a[i], z + up[i]));
            if low(i).max(low(j)) > 0.47 {
                self.m.quad("Screen", at(c[i], z + 0.45), at(c[j], z + 0.45), at(c[j], z + low(j)), at(c[i], z + low(i)));
                if self.m.near() { self.m.quad("Soffit", at(b[i], z + low(i)), at(b[j], z + low(j)), at(a[j], z + low(j)), at(a[i], z + low(i))) }
            }
            self.m.quad("Rim", at(a[i], z + up[i]), at(a[j], z + up[j]), at(b[j], z + up[j]), at(b[i], z + up[i]));
            self.m.quad("Shell", at(b[j], z + 0.45), at(b[i], z + 0.45), at(b[i], z + up[i]), at(b[j], z + up[j]));
        }
    }

    // ------------------------------------------------------------------ shape 2
    fn beat(&self) -> f64 { let n = (self.fl - self.fb) as f64; n / (n / 14.0).round().max(1.0) }
    fn swell(&self, s: &Stem, f: f64) -> f64 {
        0.5 - 0.5 * (2.0 * PI * ((f - self.fb as f64) / self.beat() + s.wave)).cos()
    }
    fn stem_ring(&self, s: &Stem, swell: f64, fine: bool) -> Ring {
        let k = 1.0 - swell;
        let r = [s.r[0] + s.give[0] * k, s.r[1] + s.give[1] * k, s.r[2] - s.give[2] * k, s.r[3] - s.give[3] * k];
        // (the same number of points at every width: measured on the widest)
        let rad = (wide(s.r).min(deep(s.r)) * 0.33).clamp(2.0, 6.5);
        if fine && self.m.l < 2 { self.crown(r, rad) } else if fine { self.fine(r, rad, s.r) } else { self.ring_as(r, rad, s.r, 4) }
    }
    fn stems(&mut self) {
        let b = inset(self.body, 0.62);
        let (w, d) = (wide(b), deep(b));
        let along_y = d >= w;
        let (short, long) = (w.min(d), w.max(d));
        let (na, nl) = if short >= 20.0 { (2, 2) } else { (1, if long / 3.0 > 11.5 && long > short * 1.7 { 3 } else { 2 }) };
        let (nx, ny) = if along_y { (na, nl) } else { (nl, na) };
        let (cw, cd) = (w / nx as f64, d / ny as f64);
        let give = cl(cw.min(cd) * 0.21, 1.0, 3.2);
        let mut die = Dice::at(self.w, self.d, self.fl as f64);
        // the tallest stands at the back, the lowest at the corner the players look at
        let share: Vec<f64> = match nx * ny { 2 => vec![1.0, 0.70], 3 => vec![1.0, 0.76, 0.50], _ => vec![1.0, 0.80, 0.62, 0.42] };
        let mut stems = vec![];
        for iy in 0..ny { for ix in 0..nx {
            let rank = match nx * ny { 4 => match (ix, iy) { (0, 1) => 0, (1, 1) => 1, (0, 0) => 2, _ => 3 }, _ => if ny > 1 { ny - 1 - iy } else { ix } };
            let (x0, y0) = (b[0] + cw * ix as f64, b[1] + cd * iy as f64);
            let lap = give * 0.5 + 0.35;
            let e = |inner: bool| if inner { lap } else { 0.0 };
            let r = [x0 - e(ix > 0), y0 - e(iy > 0), x0 + cw + e(ix + 1 < nx), y0 + cd + e(iy + 1 < ny)];
            let n = (self.fl - self.fb) as f64;
            let f1 = if rank == 0 { self.fl } else { self.fb + ro(n * (share[rank] + die.uniform(-0.03, 0.03))).max(3) };
            let give = [give; 4];
            stems.push(Stem { r, f0: self.fb, f1, wave: 0.5 * ((ix + iy) % 2) as f64, give, dz: 0.04 * rank as f64 });
        } }
        self.lanterns(&stems);
    }
    /// how far a stem's floor edge reaches past its glass: a little more on one side than on the other, drifting round
    fn drift(&self, s: &Stem, k: usize, g: &Ring, f: i64) -> Vec<f64> {
        let calm = smooth((f - s.f0) as f64 / 3.0);
        g.t.iter().map(|t| if f == s.f1 { 0.8f64 } else { 0.0 }.max(0.42 + 0.62 * calm * smooth(0.5 + 0.8 * (2.0 * PI * (2.0 * t + f as f64 / 17.0 + k as f64 * 0.3)).sin()))).collect()
    }
    /// a floor edge goes round the wider of the two floors it lies between
    fn edge(&self, s: &Stem, f: i64, fine: bool) -> Ring { self.stem_ring(s, self.swell(s, f as f64).max(self.swell(s, f as f64 - 1.0)), fine) }
    fn lanterns(&mut self, stems: &[Stem]) {
        let hl = (self.hl / FL).ceil() as i64;
        let far = self.m.l == 2;
        for f in hl..=self.fl {
            let rings: Vec<Option<Ring>> = stems.iter().map(|s| (f <= s.f1).then(|| self.stem_ring(s, self.swell(s, f as f64), false))).collect();
            let edge: Vec<Option<Ring>> = stems.iter().map(|s| (f <= s.f1).then(|| self.edge(s, f, f == s.f1 && !far))).collect();
            let offs: Vec<Vec<f64>> = stems.iter().zip(&edge).enumerate().map(|(k, (s, g))| g.as_ref().map_or(vec![], |g| self.drift(s, k, g, f))).collect();
            let outs: Vec<Vec<V2>> = edge.iter().zip(&offs).map(|(g, o)| g.as_ref().map_or(vec![], |g| g.wave(o))).collect();
            for (k, s) in stems.iter().enumerate() {
                let (Some(g), Some(e)) = (&rings[k], &edge[k]) else { continue };
                let z = f as f64 * FL - s.dz;
                let tall = |all: &[Vec<V2>]| -> Vec<Vec<V2>> { (0..stems.len()).filter(|j| *j != k && f < stems[*j].f1).map(|j| all[j].clone()).collect() };
                if f < s.f1 {
                    self.info.area += g.area * 0.93;
                    if far { continue }
                    let walls: Vec<Vec<V2>> = rings.iter().map(|g| g.as_ref().map_or(vec![], |g| g.p.clone())).collect();
                    let foot = if f == hl { self.hl - 0.3 } else { z };
                    self.glaze(g, 0.0, foot, z + FL - 0.2, &tall(&walls)); // (short of a neighbour's roof)
                    let clip: Vec<Vec<V2>> = (0..stems.len()).filter(|j| *j != k).map(|j| outs[j].clone()).filter(|o| !o.is_empty()).collect();
                    if f > hl { self.slab(e, &offs[k], z, 0.5, true, 1.15, &clip) }
                } else {
                    let tall = tall(&outs);
                    self.brim(e, &offs[k], z, cl(wide(s.r).min(deep(s.r)) * 0.11 - 0.3, 0.3, 1.8), &tall, &tall);
                    let c = g.p.iter().fold([9e9f64, 9e9, -9e9, -9e9], |a, p| [a[0].min(p[0]), a[1].min(p[1]), a[2].max(p[0]), a[3].max(p[1])]);
                    if s.f1 == self.fl { self.deck(c, e.rad, z, if self.fl > 34 { 4 } else { 3 }) } else { self.terrace(inset(c, 0.6), z, k as i64 % 2) }
                }
            }
        }
        if !far { return }
        let n: i64 = stems.iter().map(|s| s.f1 - hl).sum();
        for (k, s) in stems.iter().enumerate() {
            let all: Vec<Vec<(Ring, Vec<f64>)>> = stems.iter().enumerate().map(|(j, s)| (hl..=s.f1).map(|f| { let g = self.edge(s, f, true); let o = self.drift(s, j, &g, f); (g, o) }).collect()).collect();
            let ledge: Vec<f64> = (hl..=s.f1).map(|f| if f > hl { ((self.swell(s, f as f64 - 1.0) - self.swell(s, f as f64)) * s.give[0]).max(0.0) } else { 0.0 }).collect();
            let own = |f: i64| &all[k][(f - hl) as usize];
            self.skin(hl, s.f1, 0.95 * self.lean() * (s.f1 - hl) as f64 * (self.fl - hl) as f64 / n as f64, s.dz, s.give[0] * 0.25 * (PI * if s.f1 - hl > 38 { 4.0 } else { 3.0 } / self.beat()).powi(2), &|f| ledge[(f - hl) as usize], &|f, o| own(f).0.wave(o), &|f| own(f).1.clone(),
                &|f, d| (0..stems.len()).filter(|j| *j != k && f <= stems[*j].f1).map(|j| { let (g, o) = &all[j][(f - hl) as usize]; g.wave(&o.iter().map(|o| o - d).collect::<Vec<_>>()) }).collect());
        }
    }
    /// A planted roof half way up: a pool on a deck, or a lawn under trees.
    fn terrace(&mut self, r: R4, z: f64, kind: i64) {
        let (x, y, lx, ly) = ((r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0, wide(r), deep(r));
        if lx.min(ly) < 2.6 { return }
        if kind == 0 {
            if lx.min(ly) < 15.0 { return self.sun(r, z) }
            // on a broad roof the pool keeps to the front, and a lawn under trees lies behind it
            let k = lx.max(ly) * 0.48;
            let (a, b) = if ly >= lx { ([r[0], r[1], r[2], r[1] + k], [r[0], r[1] + k + 0.8, r[2], r[3]]) } else { ([r[2] - k, r[1], r[2], r[3]], [r[0], r[1], r[2] - k - 0.8, r[3]]) };
            self.sun(a, z);
            return self.terrace(b, z, 1)
        }
        self.lawn(x, y, lx * 0.42, ly * 0.42, if lx > ly { 0.6 } else { 0.0 }, z);
        let n = ((lx.max(ly) - 2.0) / 4.2).floor().clamp(1.0, 4.0) as i64;
        for i in 0..n {
            let t = if n == 1 { 0.18 } else { i as f64 / (n - 1) as f64 - 0.5 } * lx.max(ly) * 0.56;
            let s = lx.min(ly) * 0.14 * if i % 2 == 0 { 1.0 } else { -1.0 };
            let (a, b) = if lx > ly { (x + t, y + s) } else { (x + s, y + t) };
            self.tree(a, b, z + 0.2, 4.2, cl(lx.min(ly) * 0.2, 1.0, 1.7));
        }
    }

    // ------------------------------------------------------------------ shape 3
    fn steps(&mut self) {
        let r = inset(self.body, self.g);
        let (lx, ly) = (wide(r), deep(r));
        let n = self.fl - self.fb;
        let big = lx.min(ly) > 15.0 && n >= 16;
        // how much each step takes from the south and from the east, as a share of the plan; where it falls
        let plan: &[(f64, f64, f64)] = if big { &[(0.36, 0.27, 0.0), (0.61, 0.33, 0.29), (0.81, 0.55, 0.34)] } else { &[(0.42, 0.30, 0.0), (0.72, 0.38, 0.30)] };
        let along_y = ly >= lx;
        let mut tiers = vec![(self.first(), r)];
        for (h, a, b) in plan {
            let (s, e) = if along_y { (a * ly, b * lx) } else { (b * ly, a * lx) };
            tiers.push((self.fb + ro(n as f64 * h), [r[0], r[1] + s, r[2] - e, r[3]]));
        }
        let base = Ring::new(r, lx.min(ly) * 0.36, 2.0, 5);
        let step = 9.6 + cl((lx.min(ly) - 18.0) * 0.2, -1.4, 4.0);
        let land = Land::new(base.l, step, self.fb as f64, self.fl as f64, 0.4, self.g + 0.3, (lx + ly) / base.l, None);
        for (k, (f0, q)) in tiers.iter().enumerate() {
            let f1 = tiers.get(k + 1).map_or(self.fl, |t| t.0);
            let g = self.ring(*q, wide(*q).min(deep(*q)) * 0.36);
            let t = follow(&g, *q, &base, r);
            let k_ = k;
            let own = Land::new(g.l, step.min(8.8), *f0 as f64 - 4.0, f1 as f64 + 3.0, 0.4, self.g + 0.3, (wide(*q) + deep(*q)) / g.l, None);
            let h = self.fine(*q, g.rad, *q);
            let ht = follow(&h, *q, &base, r);
            let wave_on = |t: &[(f64, f64)], g: &Ring, f: i64| -> Vec<f64> { t.iter().zip(&g.t).map(|((a, k), o)| { let v = land.at(if k_ == 0 { *o } else { *a }, f as f64); if *k > 0.0 { v + (own.at(*o, f as f64) - v) * if k_ == 0 { 0.0 } else { *k } } else { v } }).collect() };
            let wave = |f: i64| wave_on(&t, &g, f);
            let long = |f: i64| wave_on(&ht, &h, f);
            let far = self.m.l == 2;
            self.glaze(&g, 0.0, if k == 0 { self.hl - 0.3 } else { *f0 as f64 * FL }, if far { (f0 + (k > 0) as i64) as f64 * FL } else { f1 as f64 * FL }, &[]);
            if far { self.skin(f0 + (k_ > 0) as i64, f1, if self.fl > 40 || self.fl < 24 { 1.6 } else { 1.3 } * self.lean() * (f1 - f0) as f64, 0.0, 0.0, &|_| 0.0, &|_, o| h.wave(o), &long, &|_, _| vec![]) }
            for f in if far { f1 } else { f0 + (k > 0) as i64 }..f1 { let off = wave(f); self.slab(&g, &off, f as f64 * FL, 0.5, true, 0.0, &[]) }
            self.info.area += g.area * (f1 - if k == 0 { 0 } else { *f0 }) as f64;
            let z = f1 as f64 * FL;
            let c = self.crown(*q, g.rad);
            let off = wave_on(&follow(&c, *q, &base, r), &c, f1);
            if let Some((_, u)) = tiers.get(k + 1) {
                let up = self.ring(*u, wide(*u).min(deep(*u)) * 0.36);
                self.brim(&c, &off, z, 0.0, &[], &[up.grow(0.45)]);
                // the broad side of the step
                let s = if u[1] - q[1] > q[2] - u[2] { [q[0] + g.rad * 0.33, q[1] + 0.5, q[2] - g.rad * 0.33, u[1] - 0.9] } else { [u[2] + 0.9, q[1] + g.rad * 0.33, q[2] - 0.5, q[3] - g.rad * 0.33] };
                self.terrace(s, z, k as i64 % 2);
            } else { self.brim(&c, &off, z, 0.0, &[], &[]); self.deck(*q, g.rad, z, if self.fl > 34 { 4 } else { 3 }) }
        }
    }

    // ------------------------------------------------------------------ the street
    /// a box on a wall: c a point of it, o the way it looks; u along (to the right, seen from outside), v outward
    #[allow(clippy::too_many_arguments)]
    fn on(&mut self, mat: &str, c: V2, o: V2, u0: f64, u1: f64, v0: f64, v1: f64, z0: f64, z1: f64, skip: &str) {
        let a = [-o[1], o[0]];
        let (u, v) = ((u0 + u1) / 2.0, (v0 + v1) / 2.0);
        self.m.obox(mat, [c[0] + a[0] * u + o[0] * v, c[1] + a[1] * u + o[1] * v, z0], [a[0], a[1], 0.0], [-o[0], -o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, v1 - v0, z1 - z0, skip)
    }
    /// A pair of glass doors in a metal frame, w wide, h high, in a wall through c.
    fn leaves(&mut self, c: V2, o: V2, w: f64, h: f64) {
        if !self.m.mid() { return }
        self.on("Dark", c, o, -w / 2.0, w / 2.0, 0.0, 0.06, PZ, PZ + h, "bk");
        if !self.m.near() { return }
        for s in [-1.0, 1.0] {
            let (a, b) = if s < 0.0 { (-w / 2.0 + 0.1, -0.04) } else { (0.04, w / 2.0 - 0.1) };
            self.on("Shop", c, o, a + 0.12, b - 0.12, 0.05, 0.08, PZ + 0.3, PZ + h - 0.2, "bklr");
            for (u0, u1, z0, z1) in [(a, b, 0.06, 0.3), (a, b, h - 0.2, h - 0.08), (a, a + 0.12, 0.3, h - 0.2), (b - 0.12, b, 0.3, h - 0.2)] { self.on("Rail", c, o, u0, u1, 0.05, 0.12, PZ + z0, PZ + z1, "bk") }
            self.on("Metal", c, o, s * 0.13 - 0.03, s * 0.13 + 0.03, 0.12, 0.2, PZ + 0.8, PZ + 1.7, "");
        }
    }
    /// The house door: a pale portal with a blank board over it.
    fn portal(&mut self, c: V2, o: V2, w: f64) {
        let h = 3.1;
        let a = w / 2.0;
        for s in [-1.0, 1.0] { let (p, q) = if s < 0.0 { (-a - 0.4, -a) } else { (a, a + 0.4) }; self.on("Edge", c, o, p, q, -0.1, 0.9, PZ, PZ + h, "bt") }
        self.on("Edge", c, o, -a - 0.4, a + 0.4, -0.1, 0.9, PZ + h, PZ + h + 0.85, "");
        self.leaves([c[0] + o[0] * 0.25, c[1] + o[1] * 0.25], o, w, 2.6);
        self.on("Glow", c, o, -a, a, 0.2, 0.3, PZ + 2.6, PZ + h, "bt");
        self.board(c, o, 0.9, PZ + h + 0.42, w.min(3.2), 0.55);
        self.info.doors.push([c[0] + o[0] * 0.9, c[1] + o[1] * 0.9]);
    }
    /// a blank sign board whose middle is at height z, its face v in front of c
    fn board(&mut self, c: V2, o: V2, v: f64, z: f64, w: f64, h: f64) {
        self.on("Sign", c, o, -w / 2.0, w / 2.0, v - 0.02, v + 0.08, z - h / 2.0, z + h / 2.0, if self.m.mid() { "k" } else { "kbtlr" });
        self.info.boards.push(Board { x: c[0] + o[0] * (v + 0.08), y: c[1] + o[1] * (v + 0.08), z, face: o[1].atan2(o[0]), w, h });
    }
    /// A rippled plate over the street floor: `lo` to `hi` past the outline g, planted on top as far as the tower's glass.
    /// `at_`: places (0 to 1) where the wave reaches furthest, over the doors.
    #[allow(clippy::too_many_arguments)]
    fn plate(&mut self, g: &Ring, lo: f64, hi: f64, z: f64, h: f64, doors: &[f64], inner: &[V2], green: u8) -> Vec<f64> {
        let k = ro(g.l / 13.0).max(4) as f64;
        let turn = Dice::at(g.l, z, 3.0).random();
        let off: Vec<f64> = g.t.iter().map(|t| {
            let mut v = 0.5 + 0.5 * (2.0 * PI * (t * k + turn)).sin();
            v = 0.7 * v;
            for d in doors { let mut a = (t - d).rem_euclid(1.0); if a > 0.5 { a -= 1.0 } let a = a * g.l / 3.6; let e = (-a * a * a * a).exp(); v = v * (1.0 - e) + e }
            lo + (hi - lo) * smooth(v)
        }).collect();
        let out = g.wave(&off);
        self.m.prism("Edge", &out, z - h, z, None, None);
        if self.m.near() { let u: Vec<V2> = out.iter().rev().copied().collect(); self.flat("Soffit", &u, z - h) }
        let rim: Vec<V2> = (0..g.len()).map(|i| g.out(i, off[i] - 0.4)).collect();
        self.band("Rim", &out, &rim, z, z);
        self.flat(if green == 1 { "Deck" } else { "Terrace" }, &rim, z - 0.01);
        if green > 0 && inner.len() == rim.len() { 
            let a: Vec<V2> = (0..g.len()).map(|i| g.out(i, off[i] - 0.44)).collect();
            if green == 1 { self.bed(&a, inner, z - 0.01, 0.8, true); return off }
            // paved, with a crescent of planting wherever the wave reaches out
            let deep: Vec<f64> = off.iter().map(|o| smooth(((o - lo) / (hi - lo) - 0.12) / 0.5)).collect();
            let start = (0..g.len()).find(|i| deep[*i] < 0.05).unwrap_or(0);
            let mut run = (vec![], vec![]);
            for k in 0..=g.len() {
                let i = (start + k) % g.len();
                if k < g.len() && deep[i] >= 0.05 { run.0.push(a[i]); run.1.push(lerp2(a[i], inner[i], 0.62 * deep[i])); continue }
                if run.0.len() > 2 { self.bed(&run.0, &run.1, z - 0.01, 0.8, false) }
                run = (vec![], vec![]);
            }
        }
        off
    }
    /// lamps in a soffit, one every few metres, at a share k of the way out to its edge
    fn downlights(&mut self, g: &Ring, off: &[f64], k: f64, z: f64) {
        let n = g.len();
        let every = (3.2 / (g.l / n as f64)).round().max(1.0) as usize;
        for i in 0..n { if i % every == 0 { let p = g.out(i, off[i] * k); self.m.close_up(|m| { let q: Vec<V3> = ngon(p[0], p[1], 0.16, 6, 0.0).iter().rev().map(|p| at(*p, z)).collect(); m.poly("Glow", &q) }) } }
    }
    /// Beds with a pale kerb along the lot line, from t0 to t1 of the outline g, w deep, with softly ending tips.
    fn verge(&mut self, g: &Ring, t0: f64, t1: f64, w: f64) {
        let n = self.m.pick(0.9, 2.6, (g.l * 0.05).max(5.0));
        let k = ro((t1 - t0) * g.l / n);
        if (t1 - t0) * g.l < 2.2 || w < 0.45 { return }
        let k = k.max(3);
        let (mut a, mut b) = (vec![], vec![]);
        for i in 0..=k {
            let q = i as f64 / k as f64;
            let p = g.place(t0 + (t1 - t0) * q);
            let e = (q.min(1.0 - q) * (t1 - t0) * g.l / 1.6).min(1.0).sqrt();
            let d = w * e * (0.80 + 0.2 * ((t0 + (t1 - t0) * q) * g.l * 0.55).sin());
            a.push(p.0);
            b.push([p.0[0] - p.1[0] * d.max(0.02), p.0[1] - p.1[1] * d.max(0.02)]);
        }
        let mut ring = a.clone();
        ring.extend(b.iter().rev());
        if self.m.mid() { self.m.prism("Edge", &ring, PZ, PZ + 0.4, None, None); self.band("Rim", &ring, &shrink(&ring, 0.12), PZ + 0.4, PZ + 0.4); if self.m.near() { self.flat("Green", &ring, PZ + 0.34) } }
        let (a, b): (Vec<V2>, Vec<V2>) = (1..k as usize).map(|i| (lerp2(a[i], b[i], 0.14), lerp2(a[i], b[i], 0.86))).unzip();
        if a.len() > 1 { self.bed(&a, &b, PZ + 0.36, 0.8, false) }
    }
    /// A tall glass hall behind round columns. `doors`: (side 0 south, 1 east; how far along it).
    fn hall(&mut self, doors: &[(usize, f64)], zt: f64) {
        let t = inset(self.body, self.g);
        let back = cl(wide(t).min(deep(t)) * 0.12, 1.0, 2.6);
        let q = inset(t, back);
        let g = self.ring(q, self.rad.min(wide(q).min(deep(q)) * 0.3));
        self.glaze(&g, 0.0, PZ, zt, &[]);
        let along = |r: R4, side: usize, k: f64| -> (V2, V2) { match side { 0 => ([r[0] + wide(r) * k, r[1]], [0.0, -1.0]), 1 => ([r[2], r[1] + deep(r) * k], [1.0, 0.0]), 2 => ([r[2] - wide(r) * k, r[3]], [0.0, 1.0]), _ => ([r[0], r[3] - deep(r) * k], [-1.0, 0.0]) } };
        if self.m.near() {
            // glazing bars, a foot and a cross bar at door height
            for i in 0..g.len() {
                let j = (i + 1) % g.len();
                let l = (g.p[j][0] - g.p[i][0]).hypot(g.p[j][1] - g.p[i][1]);
                let o = [(g.p[j][1] - g.p[i][1]) / l, -(g.p[j][0] - g.p[i][0]) / l];
                self.on("Rail", g.p[i], g.n[i], -0.05, 0.05, -0.02, 0.16, PZ, zt, "btk");
                let c = lerp2(g.p[i], g.p[j], 0.5);
                self.on("Edge", c, o, -l / 2.0, l / 2.0, -0.02, 0.1, PZ, PZ + 0.35, "bklr");
                self.on("Rail", c, o, -l / 2.0, l / 2.0, -0.02, 0.1, PZ + 3.1, PZ + 3.22, "klr");
            }
        }
        // timber walls inside the glass line: the back, and a panel beside each door
        for side in [2usize, 3] { let (c, o) = along(q, side, 0.5); let l = if side == 2 { wide(q) } else { deep(q) } / 2.0 - g.rad - 0.1; if l > 0.6 { self.on("Wood", c, o, -l, l * 0.35, 0.0, 0.17, PZ + 0.35, zt, "bkt") } }
        for (side, k) in doors {
            let (c, o) = along(q, *side, *k);
            let l = if *side == 0 { wide(q) } else { deep(q) };
            self.portal(c, o, cl(l * 0.22, 1.9, 3.0));
        }
        // the columns stand under the edge of the tower
        let r = cl(0.22 + self.fl as f64 * 0.007, 0.28, 0.62);
        let e = inset(t, r + 0.12);
        let rad = self.rad;
        for side in 0..4 {
            let l = if side % 2 == 0 { wide(e) } else { deep(e) };
            let n = 2 * ro((l - 2.0 * rad) / 10.5).max(1);
            for i in 0..if self.m.mid() { n } else { 0 } {
                let u = (rad * 0.6 + (l - 1.2 * rad) * i as f64 / (n - 1) as f64) / l;
                if doors.iter().any(|d| d.0 == side && (d.1 - u).abs() * l < 2.5) { continue }
                let (p, _) = along(e, side, u);
                self.post("Edge", p, r, PZ, zt, 12);
                if self.m.near() { self.post("Dark", p, r + 0.05, PZ, PZ + 0.12, 12) }
            }
        }
    }
    fn bench(&mut self, x: f64, y: f64, a: f64, l: f64) {
        if !self.m.near() { return }
        let (u, v) = ([a.cos(), a.sin(), 0.0], [-a.sin(), a.cos(), 0.0]);
        self.m.obox("Wood", [x, y, PZ + 0.38], u, v, [0.0, 0.0, 1.0], l, 0.5, 0.1, "");
        for t in [-0.36, 0.36] { self.m.obox("Edge", [x + u[0] * l * t, y + u[1] * l * t, PZ], u, v, [0.0, 0.0, 1.0], 0.3, 0.4, 0.38, "bt") }
    }
    fn lamp(&mut self, x: f64, y: f64) {
        if !self.m.near() { return }
        self.m.bx("Metal", x - 0.05, y - 0.05, PZ, x + 0.05, y + 0.05, 3.6, "bt");
        self.m.prism("Glow", &ngon(x, y, 0.2, 8, 0.0), 3.35, 3.75, Some("Metal"), Some("Glow"));
    }

    fn ground(&mut self) {
        let (x, y) = (self.w / 2.0, self.d / 2.0);
        self.m.bx("Pave", -x, -y, 0.0, x, y, PZ, "b");
        self.info.pave = PZ;
        match self.gr { 2 => self.shops(), _ => self.porch() }
    }
    /// STREET 1: a tall hall behind columns under the first wave, curved beds along the pavement. STREET 3 adds the garden.
    fn porch(&mut self) {
        let t = inset(self.body, self.g);
        let g = self.curve(t, self.rad);
        let front = match self.yard { Some(y) if deep(y) < wide(y) => 0, Some(_) => 1, _ => 9 };
        let doors: Vec<(usize, f64)> = match front { 0 => vec![(0, 0.70), (1, 0.5)], 1 => vec![(1, 0.30), (0, 0.5)], _ => vec![(0, 0.5), (1, 0.5)] };
        let (lx, ly) = (wide(t), deep(t));
        let far = |d: &(usize, f64)| -> f64 { (if d.0 == 0 { lx * d.1 - g.rad } else { lx - 2.0 * g.rad + g.rad * PI / 2.0 + ly * d.1 - g.rad }) / g.l };
        let at_: Vec<f64> = doors.iter().map(far).collect();
        self.hall(&doors, self.hl - 0.7);
        let lo = if self.wide_foot { self.g + 0.05 } else { 0.7 };
        let inner = g.grow(if self.wide_foot { self.g - 2.4 } else { 0.05 });
        let off = self.plate(&g, lo, self.g + 1.1, self.hl, 0.72, &at_, &inner, 1);
        self.downlights(&g, &off, 0.55, self.hl - 0.73);
        self.downlights(&g, &vec![-0.9; off.len()], 1.0, self.hl - 0.73);
        // beds along the lot line, open at the doors
        let v = self.ring(inset(self.body, 0.45), self.rad + self.g - 0.45);
        let (vx, vy) = (wide(self.body) - 0.9, deep(self.body) - 0.9);
        let side = |k: usize, u: f64| -> f64 { let a = v.rad * PI / 2.0; let (sx, sy) = (vx - 2.0 * v.rad, vy - 2.0 * v.rad); (match k { 0 => 0.0, 1 => sx + a, 2 => sx + sy + 2.0 * a, _ => 2.0 * sx + sy + 3.0 * a } + if k % 2 == 0 { sx } else { sy } * u) / v.l };
        let w = (self.g - 0.35).min(1.7);
        let gap = |k: usize, u: f64| 2.7 / if k == 0 { (vx - 2.0 * v.rad).max(0.1) } else { (vy - 2.0 * v.rad).max(0.1) } * if u > 0.0 { 1.0 } else { 0.0 };
        let mid = |d: &(usize, f64)| -> f64 { let (l, k) = if d.0 == 0 { (vx, lx) } else { (vy, ly) }; ((l - k) / 2.0 + k * d.1 - v.rad) / (l - 2.0 * v.rad).max(0.1) };
        let ds = doors.iter().find(|d| d.0 == 0).map(mid).unwrap_or(0.5);
        let de = doors.iter().find(|d| d.0 == 1).map(mid).unwrap_or(0.5);
        let (gs, ge) = (gap(0, 1.0), gap(1, 1.0));
        if front != 0 { self.verge(&v, side(3, 0.45) - 0.0, side(0, 0.0) + 1.0 + (ds - gs) * (vx - 2.0 * v.rad) / v.l, w); if front != 1 { self.verge(&v, side(0, 0.0) + (ds + gs) * (vx - 2.0 * v.rad) / v.l, side(1, 0.0) + (de - ge) * (vy - 2.0 * v.rad) / v.l, w) } else { self.verge(&v, side(0, 0.0) + (ds + gs) * (vx - 2.0 * v.rad) / v.l, side(0, 1.0), w) } }
        if front != 1 { self.verge(&v, side(1, 0.0) + (de + ge) * (vy - 2.0 * v.rad) / v.l, side(2, 0.5), w) }
        if front == 0 { self.verge(&v, side(1, 0.0), side(1, 0.0) + (de - ge) * (vy - 2.0 * v.rad) / v.l, w); self.verge(&v, side(3, 0.45), side(3, 1.0), w) }
        if let Some(y) = self.yard { self.garden(y) }
    }
    /// STREET 2: a curved shop front to the edge of the lot under a rippled canopy; a second floor of it below a tall tower.
    fn shops(&mut self) {
        let r = inset(self.body, 1.0);
        let g = self.ring(r, cl(wide(r).min(deep(r)) * 0.16, 1.6, 4.0));
        let c = self.curve(r, g.rad);
        let (foot, turn) = (inset(self.body, if self.wide_foot { 2.4 } else { self.g - 0.1 }), if self.wide_foot { self.rad + (self.g - 2.4).max(0.0) } else { self.rad });
        let back: Vec<V2> = c.p.iter().map(|p| cling(foot, turn, *p)).collect();
        let two = self.fb >= 5;
        let (zg, zf, zc) = (3.75, 4.85, 5.35);
        self.glaze(&g, -0.12, PZ, zg, &[]);
        let front: Vec<V2> = g.p.clone();
        self.m.prism(self.m.pick("Edge", "Edge", "Screen"), &front, zg, zf, None, None); // (it lies in shadow)
        if self.m.near() { self.m.prism("Edge", &g.grow(0.06), PZ, PZ + 0.45, None, None); let (a, b) = (g.grow(0.06), g.grow(-0.14)); self.band("Rim", &a, &b, PZ + 0.45, PZ + 0.45) }
        if self.m.near() { for i in 0..g.len() { let j = (i + 1) % g.len(); self.m.quad("Edge", at(g.out(i, -0.14), zg), at(g.out(j, -0.14), zg), at(g.p[j], zg), at(g.p[i], zg)) } }
        for side in 0..4usize {
            let (l, o) = match side { 0 => (wide(r), [0.0, -1.0]), 1 => (deep(r), [1.0, 0.0]), 2 => (wide(r), [0.0, 1.0]), _ => (deep(r), [-1.0, 0.0]) };
            let s = l - 2.0 * g.rad;
            let mid: V2 = match side { 0 => [(r[0] + r[2]) / 2.0, r[1]], 1 => [r[2], (r[1] + r[3]) / 2.0], 2 => [(r[0] + r[2]) / 2.0, r[3]], _ => [r[0], (r[1] + r[3]) / 2.0] };
            let a = [-o[1], o[0]];
            let n = ro(s / 5.0).max(if side == 0 { 2 } else { 1 });
            let bay = s / n as f64;
            for i in 0..=n { let u = -s / 2.0 + bay * i as f64; let (e, skip) = if self.m.mid() { (0.24, "bkt") } else { (0.32, "bktlr") }; self.on("Edge", mid, o, u - e, u + e, -0.14, 0.12, PZ, zg, skip) }
            for i in 0..n {
                let u = -s / 2.0 + bay * (i as f64 + 0.5);
                let c = [mid[0] + a[0] * u, mid[1] + a[1] * u];
                if side == 0 && i == n / 2 { self.portal(c, o, cl(bay - 1.6, 1.6, 2.8)); self.info.doors.rotate_right(1); continue } // (the main door comes first)
                if side > 1 { continue }
                let w = (bay - 1.0).min(3.8);
                if w >= 1.6 { self.board(c, o, 0.02, zg + 0.52, w, 0.72) }
                if side == 0 || i % 2 == 0 {
                    // a sun blind under every board on the sunny side, and every second one round the corner
                    let q = |x: f64, v: f64, z: f64| [c[0] + a[0] * x + o[0] * v, c[1] + a[1] * x + o[1] * v, z];
                    let h = w / 2.0;
                    self.m.quad("Blind", q(-h, 1.95, 2.92), q(h, 1.95, 2.92), q(h, 0.02, zg - 0.04), q(-h, 0.02, zg - 0.04));
                    if self.m.mid() { self.m.quad("Blind", q(h, 1.95, 2.92), q(-h, 1.95, 2.92), q(-h, 0.02, zg - 0.04), q(h, 0.02, zg - 0.04)) }
                    self.on("Blind", c, o, -h, h, 1.93, 1.97, 2.72, 2.92, "");
                }
                // a door at one side, a lamp each side of the board
                let e = if i % 2 == 0 { 1.0 } else { -1.0 } * (bay / 2.0 - 1.15).max(0.0);
                let p = [c[0] + a[0] * e, c[1] + a[1] * e];
                self.leaves([p[0] + o[0] * 0.02, p[1] + o[1] * 0.02], o, 1.5, 2.5);
                self.on("Rail", p, o, -0.85, 0.85, -0.1, 0.12, PZ + 2.5, PZ + 2.65, "k");
                self.info.doors.push([p[0] + o[0] * 0.1, p[1] + o[1] * 0.1]);
                for v in [-1.0, 1.0] { self.on("Glow", c, o, v * (w / 2.0 + 0.22) - 0.09, v * (w / 2.0 + 0.22) + 0.09, 0.0, 0.2, zg + 0.3, zg + 0.75, "k") }
            }
        }
        let off = self.plate(&c, 0.25, 1.3, zc, 0.5, &[], &back, if two { 0 } else { 2 });
        self.downlights(&c, &off, 0.6, zf - 0.01);
        if two {
            self.glaze(&g, -0.1, zc - 0.2, self.hl - 0.5, &[]);
            if self.m.near() { for i in 0..g.len() { self.on("Edge", g.p[i], g.n[i], -0.09, 0.09, -0.12, 0.06, zc, self.hl - 0.5, "btk") } }
            self.plate(&c, 0.3, 1.5, self.hl, 0.6, &[], &back, 2);
        }
    }
    /// STREET 3: beside the door a low round pavilion under a green roof, a pool of water and trees.
    fn garden(&mut self, y: R4) {
        let south = deep(y) < wide(y);
        let (l, e) = if south { (wide(y), deep(y)) } else { (deep(y), wide(y)) };
        // u along the front from the far end to the players' corner, v from the tower to the street
        let rect = |u0: f64, u1: f64, v0: f64, v1: f64| -> R4 { if south { [y[0] + u0, y[3] - v1, y[0] + u1, y[3] - v0] } else { [y[0] + v0, y[3] - u1, y[0] + v1, y[3] - u0] } };
        let place = |u: f64, v: f64| -> V2 { if south { [y[0] + u, y[3] - v] } else { [y[0] + v, y[3] - u] } };
        // the pavilion: glass, thin round posts, a floating pale roof with a lawn on it
        let wl = cl(l * 0.42, 5.0, 15.0);
        let q = rect(1.7, 1.7 + wl - 1.0, -0.5, e - 1.7);
        let g = self.ring(q, wide(q).min(deep(q)) * 0.48);
        self.glaze(&g, 0.0, PZ, 3.7, &[]);
        if self.m.near() { for i in 0..g.len() { self.on("Rail", g.p[i], g.n[i], -0.05, 0.05, -0.02, 0.12, PZ, 3.7, "btk"); if i % 3 == 0 { self.post("Edge", g.out(i, 0.75), 0.09, PZ, 3.7, 8) } } }
        let k = 3.0;
        let off: Vec<f64> = g.t.iter().map(|t| 1.0 + 0.32 * (2.0 * PI * (t * k + 0.1)).sin()).collect();
        self.slab(&g, &off, 4.15, 0.5, false, 0.1, &[]);
        let a: Vec<V2> = (0..g.len()).map(|i| g.out(i, off[i] - 0.4)).collect();
        let b = g.grow(-0.7);
        self.bed(&a, &b, 4.15, 0.5, true);
        self.flat("Lawn", &b, 4.17);
        let (dp, dn) = if south { ([q[2], (q[1] + q[3]) / 2.0], [1.0, 0.0]) } else { ([(q[0] + q[2]) / 2.0, q[1]], [0.0, -1.0]) };
        self.leaves(dp, dn, 1.7, 2.5);
        self.info.doors.push([dp[0] + dn[0] * 0.2, dp[1] + dn[1] * 0.2]);
        // water, trees in round beds, benches
        let (u0, u1) = (1.7 + wl + 2.0, l - 0.6);
        let len = u1 - u0;
        let half = cl((e - 2.4) * 0.27, 0.7, 2.4);
        let c = place(u0 + len * 0.5, e - 0.7 - half);
        let long = (len / 2.0 - 0.3).min(7.0);
        if south { self.pool(c[0], c[1], long, half, 0.6, PZ) } else { self.pool(c[0], c[1], half, long, 0.0, PZ) }
        // a lawn between the door and the corner, and one tree on its own at the pavilion
        let door = l * 0.70 + 2.1;
        let room = e - 2.0 * half - 1.5;
        let mut trees: Vec<(f64, f64)> = vec![(u0 - 1.2, (e - 1.4).max(1.0))];
        if l - 0.7 - door > 2.4 && room > 1.6 {
            let (a, b) = ((l - 0.5 - door) / 2.0, cl(room * 0.5, 0.8, 2.6));
            let c = place(door + a, 0.5 + b);
            if south { self.lawn(c[0], c[1], a, b, 0.4, PZ) } else { self.lawn(c[0], c[1], b, a, 0.0, PZ) }
            let n = ro(a / 2.4).clamp(1, 3);
            for i in 0..n { trees.push((door + a + if n == 1 { a * 0.3 } else { (i as f64 / (n - 1) as f64 - 0.5) * a * 1.1 }, 0.5 + b + 0.3 * (i % 2) as f64)) }
        }
        for (i, (u, v)) in trees.iter().enumerate() {
            let p = place(*u, *v);
            self.tree(p[0], p[1], PZ, 6.6, cl(e * 0.22, 1.2, 2.2));
            if self.m.near() && i == 0 { let q = ngon(p[0], p[1], 0.75, 10, 0.0); self.m.prism("Edge", &q, PZ, PZ + 0.3, Some("Green"), None) }
        }
        for u in [0.35, 0.65] { let p = place(u0 + len * u, e - 0.42); if e > 6.0 { self.bench(p[0], p[1], if south { 0.0 } else { PI / 2.0 }, 1.7) } }
        let p = place(u0 - 0.6, e - 0.6);
        self.lamp(p[0], p[1]);
        let p = place(l - 0.5, 0.6);
        self.lamp(p[0], p[1]);
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    for n in ["Edge", "Shell", "Green", "Leaf"] { m.soft.push(n.into()) }
    let (w, d, n) = (lot.w, lot.d, lot.floors.max(6) as i64);
    let fb = if n < 20 { 3 } else if n < 36 { 4 } else if n < 60 { 5 } else { 7 };
    let (x, y) = (w / 2.0, d / 2.0);
    let mut body = [-x, -y, x, y];
    let mut yard = None;
    if lot.ground == 3 {
        // the garden takes a strip along the street from the longer side
        let k = cl(w.max(d) * 0.24, 5.0, 12.0);
        if d >= w { body[1] += k; yard = Some([-x, -y, x, -y + k]) } else { body[2] -= k; yard = Some([x - k, -y, x, y]) }
    }
    let g = (wide(body).min(deep(body)) * 0.115).clamp(1.45, 3.2);
    let hl = match (lot.ground, fb) { (2, 0..=4) => 5.35, (2, _) => 9.4, (_, 0..=4) => 2.0 * FL, _ => 3.0 * FL };
    let mut b = B { m, w, d, fl: n, fb, hl, top: n as f64 * FL, body, g, rad: 0.0, gr: lot.ground, yard, wide_foot: lot.shape == 2, shape: lot.shape as u8, info: Info::default() };
    b.rad = b.round(inset(b.body, g));
    b.ground();
    match lot.shape { 1 => b.hills(), 2 => b.stems(), _ => b.steps() }
    b.info
}
