//! STEEL SUNBURST, after the Chrysler Building, New York, 1930 (William Van Alen): a brick shaft of close windows whose corner bays
//! are wrapped in level bands, a strong base of dark granite, one shoulder with steel hub caps and winged corners, and the
//! crown: seven stacked, narrowing arches of steel on all four sides, windows set in them like rays, under a slim needle. One
//! shape, one street level.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::f64::consts::PI;
use std::ops::Range;

const GH: f64 = 6.6;
const FL: f64 = 3.65;
const SILL: f64 = 0.95;
const HEAD: f64 = 2.95;
const DEEP: f64 = 0.34;
/// how far the wall of the lot's block stands inside it, and a pier out of its wall
const EDGE: f64 = 0.45;
const OUT: f64 = 0.26;
/// from pier to pier in the middle of a front, and a pier
const PITCH: f64 = 2.55;
const PIER: f64 = 1.08;

/// The seven arches of the crown, in halves of its width: how broad each is, and how high it rises for its own breadth.
const BROAD: [f64; 7] = [1.0, 0.925, 0.84, 0.738, 0.618, 0.482, 0.335];
const RISE: [f64; 7] = [0.84, 0.83, 0.85, 0.90, 1.0, 1.14, 1.36];
/// so many windows in each like rays
const RAYS: [usize; 7] = [0, 7, 7, 7, 5, 5, 3];

/// The plan of one tower: half of its walls at each stage and the floors where they end.
struct Plan { base: i32, foot: V2, stages: Vec<(V2, i32)>, spring: i32, rise: f64 }

fn plan(lot: &Lot) -> Plan {
    let n = lot.floors as i32;
    let foot = [lot.w / 2.0 - EDGE, lot.d / 2.0 - EDGE];
    let base = if n >= 60 { 6 } else if n >= 44 { 5 } else if n >= 30 { 4 } else if n >= 8 { 3 } else { 2.min(n) };
    let lap = cl(lot.w.min(lot.d) * 0.042, 0.45, 1.8);
    let a = [foot[0] - lap, foot[1] - lap];
    if lot.under { return Plan { base, foot, stages: vec![(a, n)], spring: n, rise: 0.0 } }
    let (w, l) = (a[0].min(a[1]), a[0].max(a[1]));
    let high = GH + FL * (n - 1) as f64;
    // the crown: nearly as broad as the shaft; on a low broad tower narrower and flatter
    let tall = total(1.0);
    let most = 0.245 * high;
    let half = cl(most / tall, 0.64 * w, 0.88 * w);
    let rise = cl(most / (tall * half), 0.70, 1.0);
    let c = [half, half * (l / w).min(1.45)];
    let c = if a[0] <= a[1] { c } else { [c[1], c[0]] };
    // the floors inside the lowest arch, those of the stage it stands on, and a stage between that and the shaft where the crown is much smaller
    let inside = ((0.52 * half * rise / FL).round() as i32).max(1);
    let own = ((n as f64 * 0.085).round() as i32).max(2);
    let far = (a[0] - c[0]).max(a[1] - c[1]);
    let mut stages = vec![];
    let spring = n - inside;
    if far > if n < 40 { 8.0 } else { 3.6 } {
        let part = ((n as f64 * 0.075).round() as i32).max(2);
        let t = 0.50;
        stages.push((a, spring - own - part));
        stages.push(([a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t], spring - own));
    } else { stages.push((a, spring - own)) }
    stages.push((c, spring));
    Plan { base, foot, stages, spring, rise }
}
/// Where each arch springs and how high it rises, for a crown half `h` broad; and the top of the last.
fn arches(h: f64) -> Vec<V2> {
    let mut v: Vec<V2> = vec![];
    for i in 0..7 {
        let r = RISE[i] * BROAD[i] * h;
        let z = if i == 0 { 0.0 } else { let (p, u): (V2, f64) = (v[i - 1], BROAD[i] / BROAD[i - 1]); p[0] + p[1] * (1.0 - u * u).sqrt() + 0.012 * h };
        v.push([z, r]);
    }
    v
}
fn total(h: f64) -> f64 { let a = arches(h); a[6][0] + a[6][1] }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let n = lot.floors as i32;
    let p = plan(&lot);
    k.foot(p.base);
    let ring = |h: V2| block([-h[0], -h[1], h[0], h[1]], 0.0);
    // the base, and the ledge the shaft stands on
    let foot_ring = ring(p.foot);
    let ss = sides(&foot_ring);
    foot(&mut k, &ss, p.base);
    let zb = k.z(p.base);
    k.area(&foot_ring, p.base);
    if p.base >= n { frieze(&mut k, &foot_ring, zb, 1.2, false); k.roof(&foot_ring, zb, 1.2, "Dark", "Steel", "Roof", false); return k.info }
    frieze(&mut k, &foot_ring, zb, 0.95, false);
    k.roof(&foot_ring, zb, 0.95, "Dark", "Steel", "Roof", true);
    let mut from = p.base;
    let last = p.stages.len() - 1;
    for (i, (h, f1)) in p.stages.iter().enumerate() {
        let r = ring(*h);
        let ss = sides(&r);
        for s in &ss { wall(&mut k, s, k_z(from), from..*f1) }
        k.area(&r, f1 - from);
        let z = k.z(*f1);
        if i == last && !lot.under { break }
        // the shoulder: a belt of dark brick with steel hub caps under a steel coping, and wings at its corners
        let s = cl(h[0].min(h[1]) / 14.0, 0.55, 1.35);
        let high = if lot.under { 1.3 } else if i > 0 { 1.2 } else { 1.6 + 0.8 * s };
        frieze(&mut k, &r, z, high, !lot.under && i == 0);
        k.roof(&r, z, high, "Dark", "Steel", "Roof", !lot.under);
        if i == 0 && !lot.under { for s1 in &ss { wings(&mut k, s1, z + high, s) } }
        from = *f1;
    }
    if !lot.under {
        let h = p.stages[last].0;
        crown(&mut k, h, k_z(p.spring), p.rise, n - p.spring);
        k.area(&ring(h), n - p.spring);
        k.info.eaves = k.z(n);
    }
    k.info
}
fn k_z(f: i32) -> f64 { if f <= 0 { 0.0 } else { GH + FL * (f - 1) as f64 } }

// ------------------------------------------------------------------------------------------------------------ the walls
/// How a wall is laid out: the windows of its two corner bays, how long such a bay is, and the piers of its middle.
struct Lay { ends: Vec<V2>, bay: f64, piers: Vec<V2>, pitch: f64 }
fn lay(s: &Side) -> Lay {
    let bay = if s.l < 8.5 { s.l / 2.0 } else { cl(s.l * 0.205, 2.6, 6.4) };
    let mid = s.l - 2.0 * bay;
    let n = (mid / PITCH).round().max(0.0) as usize;
    let one = if n > 0 { mid / n as f64 } else { 0.0 };
    // (a pier on each side of every window of the middle; the first and the last belong to the corner bays)
    let half = (PIER / 2.0).min(one * 0.23);
    let piers = if n > 0 { (0..=n).map(|i| { let u = bay + one * i as f64; [u - half, u + half] }).collect() } else { vec![] };
    let room = [0.62, bay - if n > 0 { half + 0.12 } else { 0.18 }];
    let m = ((room[1] - room[0] + 0.55) / 1.95).round().max(1.0) as usize;
    let w = split(&[room], m, 0.55);
    let ends = w.iter().copied().chain(w.iter().rev().map(|c| [s.l - c[1], s.l - c[0]])).collect();
    Lay { ends, bay, piers, pitch: if n > 0 { one } else { room[1] / m as f64 } }
}
/// Some floors of brick: a sheet of glass behind, a level band between the floors that goes round the corners, and light brick
/// between the windows, in close piers in the middle of the front.
fn wall(k: &mut Kit, s: &Side, z0: f64, f: Range<i32>) {
    if f.is_empty() { return }
    let (z1, far, near) = (k.z(f.end), k.m.l == 2, k.m.near());
    let back = if far { -0.08 } else { -DEEP };
    // (from afar one brick for the bands of the middle and of the corners)
    let band = if far { "BandF" } else { "Band" };
    let y = lay(s);
    let first = if y.piers.len() > 1 { (y.piers[0][1] + y.piers[1][0]) / 2.0 } else { (y.ends[0][0] + y.ends[0][1]) / 2.0 };
    let (a, b) = (s.u0(back), s.u1(back));
    // (the sheet counts its rooms from the middle of a window: two that meet there)
    k.glazing(s, "Glass", [first, b], [z0, z1 - 0.1], back, y.pitch);
    let start = first - y.pitch * ((first - a) / y.pitch).floor();
    if first - start > 0.01 { k.glazing(s, "Glass", [start, first], [z0, z1 - 0.1], back, y.pitch) }
    if start - a > 0.01 { k.quad(s, "Frame", [a, start], [z0, z1], back) }
    let all = s.span(0.0);
    let mut at = z0;
    for i in f.clone() {
        let (lo, hi) = (k.z(i) + SILL, k.z(i) + HEAD);
        k.quad(s, band, all, [at, lo], 0.0);
        if !far { k.strip(s, "Band", None, back, 0.0, lo, true) }
        if near {
            k.strip(s, "Band", None, back, 0.0, hi, false);
            for (p, h) in [(lo, 0.08), ((lo + hi) / 2.0 - 0.03, 0.06), (hi - 0.07, 0.07)] { k.quad(s, "Frame", s.span(back + 0.06), [p, p + h], back + 0.06) }
        }
        // light brick between dark courses, level round the corner bays
        if !far && lo - at > 1.0 { for e in [[all[0], y.bay], [s.l - y.bay, all[1]]] {
            let g = [if e[0] < 0.0 { s.u0(0.02) } else { e[0] }, if e[1] > s.l { s.u1(0.02) } else { e[1] }];
            k.quad(s, "Wall", g, [lo - 1.24, lo - 0.34], 0.02);
            for c in if near { vec![[lo - 0.34, lo - 0.16], [lo - 1.42, lo - 1.24]] } else { vec![[lo - 0.98, lo - 0.62]] } { let e = [if e[0] < 0.0 { s.u0(0.03) } else { e[0] }, if e[1] > s.l { s.u1(0.03) } else { e[1] }]; k.quad(s, "Dark", e, c, 0.03) }
        } }
        at = hi;
    }
    k.quad(s, band, all, [at, z1], 0.0);
    // the light brick of the corner bays, between their windows
    let z = [z0, z1];
    let mut x = all[0];
    let n = y.ends.len();
    for (i, c) in y.ends.iter().chain(&[[all[1], all[1]]]).enumerate() {
        // (not where the middle of the front lies between two bays)
        let gap = if i == n / 2 && y.piers.len() > 1 { vec![[x, y.piers[0][0]], [y.piers[y.piers.len() - 1][1], c[0]]] } else { vec![[x, c[0]]] };
        for u in gap { if u[1] - u[0] > 0.01 { if far { k.quad(s, "Wall", u, z, -0.01) } else { k.bx(s, "Wall", u, [back, -0.012], z, "bkt") } } }
        x = c[1];
    }
    for u in &y.piers { k.pier(s, "Wall", *u, [back, OUT], z, false) }
    if near && k.lean < 2 { for u in &y.piers { let c = (u[0] + u[1]) / 2.0; k.bx(s, "Wall", [c - 0.20, c + 0.20], [OUT, OUT + 0.08], z, "kbt") } }
}
/// The belt of a shoulder, over the roof's level: steel lines, and a hub cap over every pier.
fn frieze(k: &mut Kit, ring: &[V2], z: f64, h: f64, caps: bool) {
    let ss = sides(ring);
    k.steps(&ss, "Steel", z - 0.16, 0.0, &[[0.16, OUT + 0.08]]);
    for s in &ss {
        if h > 1.0 { k.quad(s, "Steel", s.span(0.04), [z + h - 0.42, z + h - 0.24], 0.04) }
        if !caps { continue }
        let y = lay(s);
        let (c, r) = (z + (h - 0.35) / 2.0, (h - 0.35) * 0.34);
        let mut at: Vec<f64> = y.piers.iter().map(|p| (p[0] + p[1]) / 2.0).collect();
        at.extend([y.bay * 0.42, s.l - y.bay * 0.42]);
        let r = r.min(y.pitch * 0.42);
        if k.m.l == 2 { for u in at { k.quad(s, "Steel", [u - r * 0.85, u + r * 0.85], [c - r * 0.85, c + r * 0.85], 0.06) } continue }
        for u in at { disc(k, s, "Steel", [u, c], r, [0.02, 0.16]); if k.m.near() { disc(k, s, "Dark", [u, c], r * 0.62, [0.16, 0.17]); disc(k, s, "Steel", [u, c], r * 0.42, [0.17, 0.30]) } }
    }
}
/// A round plate on a wall.
fn disc(k: &mut Kit, s: &Side, mat: &str, c: V2, r: f64, w: V2) {
    let n = k.m.pick(14, 8, 4);
    let q = |i: usize, w: f64| { let a = 2.0 * PI * i as f64 / n as f64; s.at(c[0] + a.cos() * r, w, c[1] + a.sin() * r) };
    let f: Vec<V3> = (0..n).map(|i| q(i, w[1])).collect();
    k.m.poly(mat, &f);
    if w[1] - w[0] > 0.05 { for i in 0..n { k.m.quad(mat, q(i, w[0]), q(i + 1, w[0]), q(i + 1, w[1]), q(i, w[1])) } }
}
/// The winged cap at the corner where this wall ends: a steel post with a finial, and three level feathers along each wall.
fn wings(k: &mut Kit, s: &Side, z: f64, t: f64) {
    let far = k.m.l == 2;
    let (hi, lo) = (0.75 * t, 1.9 * t);
    for (left, u) in [(true, 0.0), (false, s.l)] {
        let side = |a: f64, b: f64| if left { [u + a, u + b] } else { [u - b, u - a] };
        for i in 0..if far { 1 } else { 3 } {
            let (len, y) = ([3.6, 2.8, 2.0][i] * t, z + hi - 0.55 * t * i as f64);
            k.bx(s, "Steel", side(0.1, len), [-0.10, 0.34 - 0.06 * i as f64], [y - if far { 1.2 * t } else { 0.36 * t }, y], "");
        }
        if !left { continue }
        let p = s.p(0.35 * t, -0.35 * t);
        k.m.bx("Steel", p[0] - 0.62 * t, p[1] - 0.62 * t, z - lo, p[0] + 0.62 * t, p[1] + 0.62 * t, z + hi + 0.25 * t, "b");
        let y = z + hi + 0.25 * t;
        k.m.loft("Steel", &ngon(p[0], p[1], 0.55 * t, k.m.pick(10, 6, 4), 0.5), &ngon(p[0], p[1], 0.06 * t, k.m.pick(10, 6, 4), 0.5), y, y + 1.7 * t);
    }
}

// ------------------------------------------------------------------------------------------------------------ the crown
/// One side of the crown: along it, out from the middle of the building; half as long as the front, how far the front is out.
#[derive(Clone, Copy)]
struct Arm { d: V2, o: V2, a: f64, out: f64 }
impl Arm {
    /// `x` metres along, a share `t` of the way out and `w` metres before that, `z` up
    fn at(&self, x: f64, t: f64, w: f64, z: f64) -> V3 { let y = self.out * t + w; [self.d[0] * x + self.o[0] * y, self.d[1] * x + self.o[1] * y, z] }
}
fn crown(k: &mut Kit, h: V2, z0: f64, rise: f64, floors: i32) {
    let half = h[0].min(h[1]);
    let v: Vec<V2> = arches(half * rise).iter().map(|a| [z0 + a[0], a[1]]).collect();
    let arms = [Arm { d: [1.0, 0.0], o: [0.0, -1.0], a: h[0], out: h[1] }, Arm { d: [0.0, 1.0], o: [1.0, 0.0], a: h[1], out: h[0] }, Arm { d: [-1.0, 0.0], o: [0.0, 1.0], a: h[0], out: h[1] }, Arm { d: [0.0, -1.0], o: [-1.0, 0.0], a: h[1], out: h[0] }];
    let near = k.m.near();
    let lip = if k.m.l == 2 { 0.0 } else { cl(half * 0.024, 0.27, 0.36) };
    let rim = half * 0.050;
    for arm in &arms {
        for i in 0..7 {
            let (q, next) = (BROAD[i], if i < 6 { BROAD[i + 1] } else { 0.0 });
            let ([z, r], a) = (v[i], arm.a * q);
            // from foot to foot, with a joint where the next arch stands on this one's back
            let turn = if i < 6 { (next / q).acos() } else { PI / 2.0 };
            let (few, many) = (k.m.pick(3, 2, 1), k.m.pick(12, 8, 4));
            let mut th: Vec<f64> = (0..few).map(|j| turn * j as f64 / few as f64).collect();
            if i < 6 { th.extend((0..many).map(|j| turn + (PI - 2.0 * turn) * j as f64 / many as f64)) } else { th = (0..many).map(|j| PI / 2.0 * j as f64 / many as f64).collect(); th.extend((0..many).map(|j| PI / 2.0 + PI / 2.0 * j as f64 / many as f64)); }
            if i < 6 { th.extend((0..few).map(|j| PI - turn + turn * j as f64 / few as f64)) }
            th.push(PI);
            let on = |t: f64| [-t.cos() * a, z + r * t.sin()];
            // how far out the back of the arch reaches: to the next one, or to the arch round the corner
            let deep = |t: f64| (q * t.cos().abs()).max(next);
            for j in th.windows(2) {
                let (p, c) = (on(j[0]), on(j[1]));
                k.m.quad("Steel", arm.at(p[0], q, lip, p[1]), arm.at(c[0], q, lip, c[1]), arm.at(c[0], deep(j[1]), 0.0, c[1]), arm.at(p[0], deep(j[0]), 0.0, p[1]));
            }
            // the face: the crescent between this arch and the one before it
            let low = |t: f64| -> V2 { let p = on(t); if i == 0 { return ring0(p, arm.a, z0, v[0][1], half) } under(p, arm.a * BROAD[i - 1], v[i - 1]) };
            for j in th.windows(2) {
                let (p, c, e, f) = (on(j[0]), on(j[1]), low(j[0]), low(j[1]));
                let by = if i == 0 { 0.0 } else { 0.10 };
                k.m.quad("Face", arm.at(e[0], q, 0.0, e[1] - by), arm.at(f[0], q, 0.0, f[1] - by), arm.at(c[0], q, 0.0, c[1]), arm.at(p[0], q, 0.0, p[1]));
            }
            // its raised rim
            if lip > 0.0 {
                let inner = |t: f64| { let (p, l) = (on(t), low(t)); let len = (p[0] - l[0]).hypot(p[1] - l[1]); let f = if i == 0 { 1.0 } else { (rim / len.max(1e-6)).min(0.5) }; [p[0] + (l[0] - p[0]) * f, p[1] + (l[1] - p[1]) * f] };
                for j in th.windows(2) {
                    let (p, c, e, f) = (on(j[0]), on(j[1]), inner(j[0]), inner(j[1]));
                    k.m.quad("Steel", arm.at(e[0], q, lip, e[1]), arm.at(f[0], q, lip, f[1]), arm.at(c[0], q, lip, c[1]), arm.at(p[0], q, lip, p[1]));
                    if near { k.m.quad("Steel", arm.at(e[0], q, 0.0, e[1]), arm.at(f[0], q, 0.0, f[1]), arm.at(f[0], q, lip, f[1]), arm.at(e[0], q, lip, e[1])) }
                }
            }
            if i == 0 { heart(k, arm, z0, v[0][1], half, floors); continue }
            rays(k, arm, i, &|t| (low(t), on(t)), half);
        }
    }
    // the stem, out of the last arches, and the needle
    let (top, u) = (v[6][0] + v[6][1], half * rise.max(0.8));
    let n = k.m.pick(8, 8, 4);
    let prof = [[0.215, -0.24], [0.150, 0.02], [0.096, 0.20], [0.058, 0.46], [0.030, 0.82], [0.006, 1.16]];
    let few: Vec<usize> = if k.m.l == 2 { vec![0, 2, 5] } else { (0..6).collect() };
    for p in few.windows(2) { let (a, b) = (prof[p[0]], prof[p[1]]); k.m.loft("Steel", &ngon(0.0, 0.0, a[0] * u, n, 0.5), &ngon(0.0, 0.0, b[0] * u, n, 0.5), top + a[1] * u, top + b[1] * u) }
}
/// The point of the arch below (`a` half as broad, springing and rising as `v` says) on the line from its middle to `p`.
fn under(p: V2, a: f64, v: V2) -> V2 { let d = [p[0], p[1] - v[0]]; let l = 1.0 / (d[0] / a).hypot(d[1] / v[1]).max(1e-9); let l = l.min(1.0); [d[0] * l, v[0] + d[1] * l] }
/// The inner edge of the lowest arch's steel.
fn ring0(p: V2, a: f64, z0: f64, r: f64, half: f64) -> V2 { let t = 0.115 * half; let (x, y) = (p[0] / a, (p[1] - z0) / r); [x * (a - t), z0 + y * (r - t)] }
/// The wall inside the lowest arch: brick piers up to the steel, glass and level bands behind them.
fn heart(k: &mut Kit, arm: &Arm, z0: f64, r: f64, half: f64, _floors: i32) {
    let t = 0.115 * half;
    let (a, up) = (arm.a - t, r - t);
    let n = k.m.pick(14, 10, 6);
    let w = -0.30;
    let arch = |x: f64| z0 + up * (1.0 - (x / a).powi(2)).max(0.0).sqrt();
    let mut f: Vec<V3> = vec![];
    for j in 0..=n { let q = PI * j as f64 / n as f64; f.push(arm.at(q.cos() * a, 1.0, w, z0 + up * q.sin())) }
    k.m.poly("Band", &f);
    if k.m.mid() { for j in 0..n { let (q, c) = (PI - PI * j as f64 / n as f64, PI - PI * (j + 1) as f64 / n as f64); let p = |q: f64, w: f64| arm.at(q.cos() * a, 1.0, w, z0 + up * q.sin()); k.m.quad("Steel", p(q, w), p(c, w), p(c, 0.0), p(q, 0.0)) } }
    // the windows in line with those of the wall below
    let s = Side { a: { let p = arm.at(-arm.a, 1.0, 0.0, 0.0); [p[0], p[1]] }, d: arm.d, o: arm.o, l: 2.0 * arm.a, e: [1.0, 1.0] };
    let y = lay(&s);
    let mut cols: Vec<V2> = y.ends.clone();
    for p in y.piers.windows(2) { cols.push([p[0][1], p[1][0]]) }
    for c in cols {
        let (x0, x1) = (c[0] - arm.a, c[1] - arm.a);
        let high = arch(x0).min(arch(x1)) - 0.45;
        let mut z = z0;
        while z + SILL + 0.7 < high {
            // (from afar one sheet a column)
            let (lo, hi) = if k.m.l == 2 { (z0 + SILL, high) } else { (z + SILL, (z + HEAD).min(high)) };
            k.next();
            k.pane(&s, "Glass", c, [lo, hi], w + 0.04, 0.0);
            if k.m.near() { for q in [[lo, lo + 0.08], [hi - 0.08, hi], [(lo + hi) / 2.0 - 0.03, (lo + hi) / 2.0 + 0.03]] { k.quad(&s, "Frame", c, q, w + 0.07) } }
            z += if k.m.l == 2 { 999.0 } else { FL };
        }
    }
    let mut piers = y.piers.clone();
    let m = y.ends.len();
    let mut x = 0.0;
    for (i, c) in y.ends.iter().chain(&[[s.l, s.l]]).enumerate() { if i == m / 2 && y.piers.len() > 1 { piers.push([x, y.piers[0][0]]); piers.push([y.piers[y.piers.len() - 1][1], c[0]]) } else { piers.push([x, c[0]]) } x = c[1] }
    for u in piers {
        // (their heads stop behind the steel)
        let (x0, x1) = ((u[0] - arm.a).max(-a), (u[1] - arm.a).min(a));
        if x1 - x0 < 0.05 { continue }
        let zt = |x: f64| arch(x) + 0.02;
        let o = if k.m.l == 2 { 0.0 } else { OUT - 0.02 };
        let mut f = vec![arm.at(x0, 1.0, o, z0), arm.at(x1, 1.0, o, z0)];
        let bits = if x1 - x0 > 0.9 { 4 } else { 1 };
        for j in 0..=bits { let x = x1 + (x0 - x1) * j as f64 / bits as f64; if zt(x) - z0 > 0.05 { f.push(arm.at(x, 1.0, o, zt(x))) } }
        if f.len() > 2 { k.m.poly("Wall", &f) }
        if k.m.mid() { for (x, l) in [(x0, true), (x1, false)] { let h = zt(x); if h - z0 < 0.1 { continue } let q = [arm.at(x, 1.0, w, z0), arm.at(x, 1.0, o, z0), arm.at(x, 1.0, o, h), arm.at(x, 1.0, w, h)]; if l { k.m.poly("Wall", &q) } else { k.m.poly("Wall", &[q[1], q[0], q[3], q[2]]) } } }
    }
}
/// The windows of one arch, three-cornered, set like rays round it: each in a raised frame of steel.
fn rays(k: &mut Kit, arm: &Arm, i: usize, span: &dyn Fn(f64) -> (V2, V2), half: f64) {
    let n = if k.m.l == 2 && i > 4 { 1 } else { RAYS[i] };
    let q = BROAD[i];
    let ends = 0.155 * PI;
    let one = (PI - 2.0 * ends) / n as f64;
    for j in 0..n {
        let c = ends + one * (j as f64 + 0.5);
        let mix = |t: f64, s: f64| { let (l, o) = span(t); [l[0] + (o[0] - l[0]) * s, l[1] + (o[1] - l[1]) * s] };
        let (l, o) = span(c);
        if (o[0] - l[0]).hypot(o[1] - l[1]) < half * 0.10 { continue }
        let tri = |by: f64| [mix(c - one * (0.36 + by), 0.10 - by * 0.7), mix(c + one * (0.36 + by), 0.10 - by * 0.7), mix(c, 0.76 + by)];
        let t = tri(0.0);
        // (drawn from its left foot: along the arch that is the other way round on its far half only in height)
        let w = k.m.pick(0.05, 0.06, 0.08);
        let f: Vec<V3> = t.iter().map(|p| arm.at(p[0], q, w, p[1])).collect();
        k.next();
        let room = (i * 13 + j * 5) as f64 * 1.6 + 0.3;
        k.m.poly_uv("Glass", &f, &[[room, 3.55 * (20 + i) as f64 + 0.9], [room + 1.0, 3.55 * (20 + i) as f64 + 0.9], [room + 0.5, 3.55 * (20 + i) as f64 + 3.2]], [160.0, 3.55 * 60.0]);
        if !k.m.near() { continue }
        let (e, d) = (tri(0.10), 0.05 + half * 0.014);
        for a in 0..3 {
            let b = (a + 1) % 3;
            let p = |v: V2, w: f64| arm.at(v[0], q, w, v[1]);
            k.m.quad("Steel", p(e[a], d), p(e[b], d), p(t[b], d), p(t[a], d));
            k.m.quad("Steel", p(e[a], 0.0), p(e[b], 0.0), p(e[b], d), p(e[a], d));
            k.m.quad("Steel", p(t[b], 0.05), p(t[a], 0.05), p(t[a], d), p(t[b], d));
        }
    }
}

// ------------------------------------------------------------------------------------------------------------ the base
/// The street floors: dark granite and steel with a lobby behind it, a tall portal in the middle of the main front, and light
/// stone with pairs of windows over it.
fn foot(k: &mut Kit, ss: &[Side], base: i32) {
    let top = k.z(base);
    let head = GH - 0.9;
    let high = if base > 2 { 2 } else { 1 };
    let win = Win { panes: Panes::Tee(3), frame: "Steel", deep: 0.40, bar: 0.09, glass: "Lobby", ..WIN };
    for s in ss {
        let n = ((s.l - 1.6) / 5.4).round().max(1.0) as usize;
        let n = if s.main() && n % 2 == 0 && (s.l - 1.6) / (n + 1) as f64 > 4.2 { n + 1 } else { n };
        let mid = if s.main() { n / 2 } else { usize::MAX };
        // (the bay of the portal is the broadest)
        let wide = if mid < n && n > 2 { 1.35 } else { 1.0 };
        let b = (s.l - 1.6) / (n as f64 - 1.0 + wide);
        let edge = |i: usize| 0.8 + b * (i as f64 + if i > mid { wide - 1.0 } else { 0.0 });
        let cols: Vec<V2> = (0..n).map(|i| [edge(i) + 0.55, edge(i + 1) - 0.55]).collect();
        let street = s.street();
        let zg = k.z(1);
        let door = if base > 2 { k.z(high + 1) - 1.0 } else { head };
        let small = |c: &V2| { let m = (c[0] + c[1]) / 2.0; [m - 1.2f64.min(b * 0.3), m + 1.2f64.min(b * 0.3)] };
        let holes: Vec<Hole> = cols.iter().enumerate().map(|(i, c)| if i == mid { hole(*c, 0.0, if door > zg { zg } else { head }) } else if street { hole(*c, 0.7, head) } else { hole(small(c), 1.4, head - 0.6) }).collect();
        k.panel(s, "Granite", s.span(0.0), [0.0, zg], 0.0, &holes);
        for (i, h) in holes.iter().enumerate() { if i != mid { k.win(s, h, 0.0, "Granite", &Win { glass: if street { "Lobby" } else { "Glass" }, ..win }) } }
        // the floors over it: two windows to a bay
        if base > 1 {
            let mut z = zg;
            // (a line of steel, up to the portal)
            let cut = mid != usize::MAX && door > zg;
            for u in if cut { vec![[0.0, cols[mid][0]], [cols[mid][1], s.l]] } else { vec![[0.0, s.l]] } { if u[1] - u[0] > 0.1 { z = k.ledge(&[s.part(u[0], u[1])], "Steel", zg - 0.10, 0.0, &[[0.14, 0.10]]) } }
            let z = z.min(zg + 0.04);
            let rows = k.rows(1, base, 0.85, 3.0);
            let part = |u: V2, cols: &[V2], k: &mut Kit| if u[1] - u[0] > 0.05 { let pairs = split(cols, 2, 0.45); k.windows(s, &Grid { mat: "Stone", u, z: [z, top], cols: &pairs, rows: &rows, win: &Win { panes: Panes::Sash(1, 1), frame: "Frame", deep: 0.34, bar: 0.08, ..WIN }, apron: "Band", ..GRID }) };
            let c: Vec<V2> = cols.iter().map(|c| [c[0] + 0.25, c[1] - 0.25]).collect();
            let all = s.span(0.0);
            if mid == usize::MAX || door <= zg { part(all, &c, k) } else {
                // (round the portal)
                let m = cols[mid];
                part([all[0], m[0]], &c[..mid], k); part([m[1], all[1]], &c[mid + 1..], k);
                let over: Vec<V2> = split(&[c[mid]], 2, 0.45);
                k.windows(s, &Grid { mat: "Stone", u: m, z: [door, top], cols: &over, rows: &k.rows(high + 1, base, 0.85, 3.0), win: &Win { panes: Panes::Sash(1, 1), frame: "Frame", deep: 0.34, bar: 0.08, ..WIN }, apron: "Band", ..GRID });
            }
        }
        if mid != usize::MAX { portal(k, s, cols[mid], door, head) }
        // piers of granite at the street, which end as blocks over the first course
        for i in 0..=n {
            let u = edge(i);
            let p = [if i == 0 { s.u0(0.16) } else { u - 0.42 }, if i == n { s.u1(0.16) } else { u + 0.42 }];
            k.pier(s, "Granite", p, [0.0, 0.16], [0.0, zg + 0.5], true);
            if base > 1 { k.pier(s, "Stone", p, [0.0, 0.14], [zg + 0.5, top], false) }
        }
    }
}
/// The portal: a tall opening through the first floors, its jambs stepped, glass behind steel in level zigzags, doors under a hood.
fn portal(k: &mut Kit, s: &Side, u: V2, high: f64, head: f64) {
    let t = ((u[1] - u[0]) * 0.07).min(0.34);
    let deep = 0.9;
    let zs = high.max(head);
    // (three frames of granite, each a step farther in)
    let far = k.m.l == 2;
    if !far { for i in 0..3 {
        let (a, w) = ([u[0] + t * i as f64, u[1] - t * i as f64], [-deep * (i + 1) as f64 / 3.0, -deep * i as f64 / 3.0]);
        let h = zs - t * i as f64;
        let mat = if i == 1 { "Steel" } else { "Granite" };
        k.cheeks(s, mat, a, w, [0.0, h]);
        k.strip(s, mat, Some(a), w[0], w[1], h, false);
        let b = [a[0] + t, a[1] - t];
        for x in [[a[0], b[0]], [b[1], a[1]]] { k.quad(s, mat, x, [0.0, h], w[0]) }
        k.quad(s, mat, b, [h - t, h], w[0]);
    } }
    let g = if far { u } else { [u[0] + 3.0 * t, u[1] - 3.0 * t] };
    let w = if far { -0.10 } else { -deep };
    let c = (g[0] + g[1]) / 2.0;
    k.pane(s, "Lobby", g, [0.0, zs - if far { 0.0 } else { 3.0 * t }], w, 0.0);
    if far { k.info.doors.push(s.p(c, 0.0)); return }
    let hood = 3.6f64.min(head - 0.5);
    k.door(s, [c - ((g[1] - g[0]) / 2.0 - 0.1).min(1.7), c + ((g[1] - g[0]) / 2.0 - 0.1).min(1.7)], 0.0, hood - 0.3, w + 0.14, "Steel", "Lobby", 2);
    k.bx(s, "Steel", [g[0], g[1]], [w, w + 0.55], [hood - 0.3, hood], "k");
    if !k.m.near() { return }
    // steel bars over the doors, in rays from the hood
    let (y0, y1) = (hood, zs - 3.0 * t);
    if y1 - y0 < 0.8 { return }
    let half = (g[1] - g[0]) / 2.0;
    for i in 0..7 {
        let a = PI * (i as f64 + 0.5) / 7.0;
        let l = (half / a.cos().abs().max(1e-6)).min((y1 - y0) / a.sin().max(1e-6)) - 0.05;
        k.beam(s.at(c, w + 0.06, y0), s.at(c + a.cos() * l, w + 0.06, y0 + a.sin() * l), 0.08, "Steel");
    }
    for r in [0.45, 0.8] { let y = y0 + (y1 - y0) * r; k.quad(s, "Steel", g, [y - 0.04, y + 0.04], w + 0.05) }
}
