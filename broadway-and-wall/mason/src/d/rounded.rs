//! ROUND-CORNER APARTMENTS, after the second phase of Bronx Point, Exterior Street, New York, 2026: one block of dusty rose
//! brick with softly rounded corners that have a bent window of their own, close upright piers with a window to a bay and dark
//! panels between the floors, thin pale bands that tie five floors together, and piers that meet in an arch under every band,
//! on two floors of rust brick. Shapes: one neat step near the top; a sheer block that ends in a row of blind arches; a great
//! round street corner.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.2;
const FL: f64 = 3.2;
/// from pier to pier, how wide a pier is, how far behind it the windows stand, and how far the street floors stand out
const PITCH: f64 = 2.85;
const PIER: f64 = 0.94;
const DEEP: f64 = 0.50;
const OUT: f64 = 0.16;
/// how far the rib of a pier stands out, a pale band (in front of the ribs, so that it runs straight), how high the band is, and
/// the plain brick between an arch and its band
const RIB: f64 = 0.12;
const BAND: f64 = 0.24;
const HIGH: f64 = 0.36;
const COURSE: f64 = 0.46;
/// the windows of a floor, over its level
const ROW: V2 = [0.70, 2.84];

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.m.soft.push("Curve".into());
    k.m.soft.push("BaseCurve".into());
    let (hw, hd, n) = (lot.w / 2.0 - 0.42, lot.d / 2.0 - 0.42, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let q = [-hw, -hd, hw, hd];
    let small = (slim * 0.105).clamp(1.15, 2.1);
    let great = if lot.shape == 3 { (slim * 0.24).clamp(3.0, 8.6) } else { 0.0 };
    let up = if lot.shape == 2 || lot.step() || n < 5 { 0 } else { ((n as f64 * 0.16).round() as i32).clamp(1, 6) };
    let main = n - up;
    let base = if lot.raised { 1 } else if main >= 5 { 2 } else { 1 };
    k.foot(base);
    let at = |k: &Kit, q: [f64; 4]| Plan::new(k, q, [small, if great > 0.0 { great } else { small }, small, small], great > 0.0);
    let p = at(&k, q);
    foot(&mut k, &p, lot.ground, base);
    let y = k.z(base) - 0.30;
    let z = band(&mut k, &p, y, true);
    shaft(&mut k, &p, z, base..main);
    crown(&mut k, &p, main, if up > 0 || lot.under { 1 } else if lot.shape == 2 && n > 5 { 3 } else { 2 });
    k.area(&p.ring, main);
    if up > 0 {
        // the last floors stand back by one bay, with the same corners: their piers stand over the piers below
        let of = |on: fn(&Side) -> bool| p.ss.iter().zip(&p.open).filter(|s| *s.1 && on(s.0)).map(|s| bays(s.0)).max_by(|a, b| a.0.cmp(&b.0)).unwrap_or((1, PITCH));
        let (x, y) = (of(|s| s.o[1] < -0.99), of(|s| s.o[0] > 0.99));
        let few = if slim < 14.0 { 0.75 } else { 1.2 };
        let set = if x.0.min(y.0) >= 5 { [x.1, y.1] } else { [few; 2] };
        let p = at(&k, [q[0] + set[0], q[1] + set[1], q[2] - set[0], q[3] - set[1]]);
        let z = k.z(main);
        shaft(&mut k, &p, z, main..n);
        crown(&mut k, &p, n, 2);
        k.area(&p.ring, up);
    }
    k.info
}

/// The walls of one tier, and which of them have windows; `turns`: the round corners, their pieces and which of those a bent
/// window goes through (none in a small one, which is solid brick).
struct Plan { ring: Vec<V2>, ss: Vec<Side>, open: Vec<bool>, turns: Vec<(Range<usize>, Range<usize>)> }
impl Plan {
    fn new(k: &Kit, b: [f64; 4], r: [f64; 4], great: bool) -> Plan {
        let [x0, y0, x1, y1] = b;
        let c = [[x0 + r[0], y0 + r[0]], [x1 - r[1], y0 + r[1]], [x1 - r[2], y1 - r[2]], [x0 + r[3], y1 - r[3]]];
        let quarter = std::f64::consts::FRAC_PI_2;
        let (mut ring, mut open, mut turns) = (vec![], vec![], vec![]);
        for i in 0..4 {
            // (the great corner: a bay to each piece)
            let bays = great && i == 1;
            let end = PIER / 2.0 / (r[i] * quarter);
            let bent = !bays && end < 0.25;
            let t: Vec<f64> = if bent {
                let n = k.m.pick(if k.lean > 1 { 3 } else { 4 }, 2, 1);
                std::iter::once(0.0).chain((0..=n).map(|j| end + (1.0 - 2.0 * end) * j as f64 / n as f64)).chain([1.0]).collect()
            } else {
                let n = if bays { (r[i] * quarter / PITCH).round().max(2.0) as usize } else { k.m.pick(if k.lean > 1 { 5 } else { 7 }, 4, 2) };
                (0..=n).map(|j| j as f64 / n as f64).collect()
            };
            let (from, n) = (ring.len(), t.len() - 1);
            if !bays { turns.push((from..from + n, if bent { from + 1..from + n - 1 } else { 0..0 })) }
            for (j, t) in t.iter().enumerate() { let a = quarter * (i as f64 + 2.0 + t); ring.push([c[i][0] + a.cos() * r[i], c[i][1] + a.sin() * r[i]]); open.push(j == n || bays) }
        }
        let ss = sides(&ring);
        Plan { ring, ss, open, turns }
    }
}
/// The bays of a wall: how many and how wide.
fn bays(s: &Side) -> (usize, f64) { let n = (s.l / PITCH - 0.12).round().max(1.0) as usize; (n, s.l / n as f64) }
fn openings(s: &Side) -> Vec<V2> { let (n, b) = bays(s); let h = (PIER / 2.0).min(b * 0.28); (0..n).map(|i| [b * i as f64 + h, b * (i + 1) as f64 - h]).collect() }

/// A pale band round the block. The great one lies on the street floors.
fn band(k: &mut Kit, p: &Plan, z: f64, great: bool) -> f64 {
    if great { k.ledge(&p.ss, "Stone", z, 0.0, &[[0.16, OUT + 0.08], [0.28, OUT + 0.18]]) } else { k.ledge(&p.ss, "Stone", z, 0.0, &[[HIGH, BAND]]) }
}

// ------------------------------------------------------------------------------------------------------ the round corners
/// How high an opening `z` with an arch of `arch` is at `n` even steps across.
fn bow(n: usize, z: V2, arch: f64) -> Vec<f64> { (0..=n).map(|j| { let x = 2.0 * j as f64 / n as f64 - 1.0; z[1] - arch + arch * (1.0 - x * x).max(0.0).sqrt() }).collect() }
/// A sheet that bends with a corner, `w` out from its wall.
fn bent(k: &mut Kit, on: &[Side], mat: &str, z: V2, arch: f64, w: f64) {
    if arch <= 0.0 { for s in on { k.quad(s, mat, s.span(w), z, w) } return }
    let t = bow(on.len(), z, arch);
    for (j, s) in on.iter().enumerate() { let u = s.span(w); k.m.poly(mat, &[s.at(u[0], w, z[0]), s.at(u[1], w, z[0]), s.at(u[1], w, t[j + 1]), s.at(u[0], w, t[j])]) }
}
/// The brick of a round corner, `w` out, with openings in it that bend with it: each `(from, to)` with its arch, `deep` behind the wall.
#[allow(clippy::too_many_arguments)]
fn turn(k: &mut Kit, all: &[Side], on: &[Side], mat: [&str; 2], z: V2, w: f64, deep: f64, holes: &[Hole]) {
    if on.is_empty() { for s in all { k.quad(s, mat[0], s.span(w), z, w) } return }
    for s in [&all[0], &all[all.len() - 1]] { k.quad(s, mat[0], s.span(w), z, w) }
    let mut y = z[0];
    for h in holes.iter().map(|h| (h.z, h.arch)).chain([([z[1]; 2], 0.0)]) { bent(k, on, mat[0], [y, h.0[0]], 0.0, w); y = h.0[1] }
    let (n, b) = (on.len(), w - deep);
    for h in holes {
        let t = bow(n, h.z, h.arch);
        let (l, r) = (&on[0], &on[n - 1]);
        k.m.quad(mat[1], l.at(l.u0(w), w, h.z[0]), l.at(l.u0(b), b, h.z[0]), l.at(l.u0(b), b, t[0]), l.at(l.u0(w), w, t[0]));
        k.m.quad(mat[1], r.at(r.u1(b), b, h.z[0]), r.at(r.u1(w), w, h.z[0]), r.at(r.u1(w), w, t[n]), r.at(r.u1(b), b, t[n]));
        for (j, s) in on.iter().enumerate() {
            if h.arch > 0.0 {
                // (the arch has twice as many pieces as the corner)
                let m = k.m.pick(2, 2, 1);
                let t = bow(n * m, h.z, h.arch);
                let (u, v) = (s.span(w), s.span(b));
                let x = |u: V2, i: usize| u[0] + (u[1] - u[0]) * i as f64 / m as f64;
                // (a fan from the corner of the hole: the arch bulges towards it)
                let left = 2 * j < n;
                let top = if left { u[0] } else { u[1] };
                let mut q: Vec<V3> = vec![s.at(top, w, h.z[1])];
                q.extend((0..=m).map(|i| s.at(x(u, i), w, t[j * m + i])));
                if h.z[1] - t[if left { j * m + m } else { j * m }] > 1e-3 { let c = s.at(if left { u[1] } else { u[0] }, w, h.z[1]); if left { q.push(c) } else { q.insert(1, c) } }
                q.dedup_by(|a, b| dot(sub(*a, *b), sub(*a, *b)) < 1e-6);
                if q.len() > 3 && dot(sub(q[0], q[q.len() - 1]), sub(q[0], q[q.len() - 1])) < 1e-6 { q.pop(); }
                if q.len() > 2 { k.m.poly(mat[0], &q) }
                if k.m.near() { for i in 0..m { let (l, r) = (t[j * m + i], t[j * m + i + 1]); k.m.quad(mat[1], s.at(x(u, i + 1), w, r), s.at(x(u, i), w, l), s.at(x(v, i), b, l), s.at(x(v, i + 1), b, r)) } }
            } else if k.m.near() { k.strip(s, mat[1], None, b, w, h.z[1], false) }
            if h.z[0] > 0.01 { k.strip(s, mat[1], None, b, w, h.z[0], true) }
        }
    }
}
/// One window that bends with a corner, on a panel that lies at `w`: its frame, its glass in front, and an upright bar at each of `bars`.
fn bay(k: &mut Kit, on: &[Side], z: V2, w: f64, room: usize, bars: &[usize]) {
    let near = k.m.near();
    let t = if near { 0.07 } else { 0.0 };
    if near { bent(k, on, "Frame", z, 0.0, w + 0.03) }
    let w = w + if near { 0.055 } else { 0.03 };
    // (one room behind all its pieces: the measures of kit's own `pane`)
    let (n, o, r) = (on.len(), (room * 7 % 98) as f64 * 1.6, ((z[0] - k.gh) / k.fl + 1.0).floor().max(0.0) * 3.55);
    let x = |f: f64| o + 0.08 + 1.44 * f / n as f64;
    let top = 3.55 * (k.n + 5) as f64;
    for (j, s) in on.iter().enumerate() {
        let u = s.span(w);
        let u = [u[0] + if j == 0 { t } else { 0.0 }, u[1] - if j + 1 == n { t } else { 0.0 }];
        let z = [z[0] + t, z[1] - t];
        k.m.quad_uv("Glass", s.at(u[0], w, z[0]), s.at(u[1], w, z[0]), s.at(u[1], w, z[1]), s.at(u[0], w, z[1]), [[x(j as f64), r + 0.8], [x(j as f64 + 1.0), r + 0.8], [x(j as f64 + 1.0), r + 3.46], [x(j as f64), r + 3.46]], [98.0 * 1.6, top]);
        if near && bars.contains(&j) { k.quad(s, "Frame", [u[0] - 0.035, u[0] + 0.035], z, w + 0.012) }
    }
}

// ---------------------------------------------------------------------------------------------------------- the walls
/// The floors over the street: groups of about five, each under a row of arches and a pale band.
fn shaft(k: &mut Kit, p: &Plan, z0: f64, f: Range<i32>) {
    let n = f.end - f.start;
    if n < 1 { return }
    let parts = (n as f64 / 5.0).round().max(1.0) as i32;
    let win = Win { panes: Panes::Part(0.64), frame: "Frame", bar: k.m.pick(0.065, 0.065, 0.0), sill: "", ..WIN };
    // (floors left over go to the upper groups, one each: the groups never shrink on the way up)
    let from = |i: i32| f.start + i * (n / parts) + (i - (parts - n % parts)).max(0);
    // (a band lies a little over the floor, so that the arches under it have room; the top of a tier has its own)
    let tops: Vec<f64> = (0..parts).map(|i| k.z(from(i + 1)) + if i + 1 < parts { 0.06 } else { -0.16 }).collect();
    if k.m.l == 2 { return afar(k, p, z0, f, &tops, &win) }
    let mut z = z0;
    for i in 0..parts {
        let g = from(i)..from(i + 1);
        let (top, end) = (tops[i as usize], i + 1 == parts);
        let rows = k.rows(g.start, g.end, ROW[0], ROW[1]);
        // (the band under them has a course of brick on it before the openings begin)
        let span = [(z + 0.24).min(rows[0][0]), top - if end { COURSE - 0.14 } else { COURSE }];
        for (s, _) in p.ss.iter().zip(&p.open).filter(|s| *s.1) {
            let holes: Vec<Hole> = openings(s).iter().map(|u| Hole { u: *u, z: span, arch: (u[1] - u[0]) * 0.5 }).collect();
            // (in the middle distance one sheet of glass behind all the piers, and a panel to each floor across it)
            let none = [[span[1] - 0.1, span[1]]];
            let own: &[V2] = if k.m.near() { &rows } else { &none };
            k.tall(s, &Tall { mat: "Wall", back: "Panel", u: s.span(0.0), z: [z, top], w: 0.0, deep: DEEP, low: 0.0, win: &Win { panes: if s.street() || k.lean < 1 { win.panes } else { Panes::One }, ..win } }, &holes, own);
            // (behind the arches of the middle level nobody looks past the brick)
            if k.m.l == 1 {
                for h in &holes { k.cheeks(s, "Wall", h.u, [-DEEP, 0.0], [h.z[1] - h.arch, h.z[1]]) }
                let u = [holes[0].u[0], holes[holes.len() - 1].u[1]];
                k.glazing(s, "Glass", u, span, 0.03 - DEEP, bays(s).1);
                let mut y = span[0];
                for r in &rows { k.quad(s, "Panel", u, [y, r[0] + 0.07], 0.08 - DEEP); y = r[1] - 0.07 }
            }
            if !k.m.near() { continue }
            // a slim rib up the middle of each pier, and lines on the panels people look up at
            let (n, b) = bays(s);
            if k.lean < 2 { for j in 0..=n { if (j == 0 || j == n) && s.l < PITCH * 1.5 { continue } let u = b * j as f64; k.bx(s, "Wall", [u - 0.16, u + 0.16], [-0.03, RIB], [z, top], "kbt") } }
            // (the glass stands a little behind its frame: a sill between the two, for somebody who looks down on it)
            if k.lean < 2 { for h in &holes { for r in &rows { k.strip(s, "Frame", Some(h.u), -DEEP - 0.05, -DEEP, r[0], true) } } }
            if i == 0 { for h in &holes { for r in &rows { let y = r[0] - 0.45; if y > z + 0.1 { k.quad(s, "Frame", h.u, [y, y + 0.05], 0.012 - DEEP) } } } }
        }
        for (c, (all, on)) in p.turns.iter().enumerate() {
            let (all, on) = (&p.ss[all.clone()], &p.ss[on.clone()]);
            let wide = on.iter().map(|s| s.l).sum::<f64>();
            let h = Hole { u: [0.0, wide], z: span, arch: wide * 0.5 };
            turn(k, all, on, ["Curve", "Wall"], [z, top], 0.0, DEEP, if on.is_empty() { &[] } else { std::slice::from_ref(&h) });
            if on.is_empty() { continue }
            bent(k, on, "Panel", span, 0.0, -DEEP);
            for (j, r) in rows.iter().enumerate() {
                let r = [r[0], if j + 1 == rows.len() { span[1] } else { r[1] }];
                bay(k, on, r, -DEEP, c * 41 + (g.start as usize + j) * 5 + 3, &[on.len() / 2]);
            }
        }
        // (and on the edges of the great corner, looking between its two walls)
        if k.m.near() && k.lean < 2 { for j in 0..p.ss.len() {
            let (s, t) = (&p.ss[j], &p.ss[(j + 1) % p.ss.len()]);
            if !p.open[j] || !p.open[(j + 1) % p.ss.len()] { continue }
            let l = (s.d[0] + t.d[0]).hypot(s.d[1] + t.d[1]);
            let d = [(s.d[0] + t.d[0]) / l, (s.d[1] + t.d[1]) / l];
            k.bx(&Side { a: t.a, d, o: [d[1], -d[0]], l: 1.0, e: [0.0; 2] }, "Wall", [-0.16, 0.16], [-0.12, RIB], [z, top], "kbt");
        } }
        z = if end { top } else { band(k, p, top, false) };
    }
}
/// The same floors from afar: piers the whole height, and at the end of each group brick and a stripe of stone.
fn afar(k: &mut Kit, p: &Plan, z0: f64, f: Range<i32>, tops: &[f64], win: &Win) {
    let end = tops[tops.len() - 1];
    let rise = (PITCH - PIER) * 0.5;
    let heads: Vec<V2> = tops.iter().map(|t| [t - COURSE - rise * 0.42, *t]).collect();
    let rows: Vec<V2> = k.rows(f.start, f.end, ROW[0], ROW[1]).iter().map(|r| match heads.iter().find(|h| h[0] < r[1] && h[1] > r[0]) { Some(h) => [r[0], h[0]], None => *r }).collect();
    for (s, _) in p.ss.iter().zip(&p.open).filter(|s| *s.1) {
        k.windows(s, &Grid { mat: "Wall", u: s.span(0.0), z: [z0, end], cols: &openings(s), rows: &rows, apron: "Panel", win: &Win { deep: 0.45, ..*win }, ..GRID });
    }
    for (all, on) in &p.turns {
        let (all, on) = (&p.ss[all.clone()], &p.ss[on.clone()]);
        if on.is_empty() { for s in all { k.quad(s, "WallF", s.span(0.0), [z0, end], 0.0) } continue }
        for s in [&all[0], &all[all.len() - 1]] { k.quad(s, "WallF", s.span(0.0), [z0, end], 0.0) }
        for s in on {
            k.glazing(s, "Glass", s.span(0.0), [z0, end], 0.0, 2.4);
            let mut y = z0;
            for r in &rows { let lone = heads.iter().any(|h| h[0] < r[0] && h[1] > y); if !lone { k.quad(s, "Panel", s.span(0.06), [y, r[0]], 0.06) } y = r[1] }
            k.quad(s, "WallF", s.span(0.06), [y, end], 0.06);
        }
    }
    for (i, h) in heads.iter().enumerate().take(heads.len() - 1) {
        let next = rows.iter().find(|r| r[0] > h[1]).map_or(h[1], |r| r[0]);
        for (j, s) in p.ss.iter().enumerate() {
            // (the brick between two groups, where the wall has windows)
            let on = p.open[j] || p.turns.iter().any(|t| t.1.contains(&j));
            if on { k.quad(s, "WallF", s.span(0.06), [h[0], next - 0.24], 0.06) }
            k.quad(s, "Stone", s.span(0.14), [tops[i] - 0.06, tops[i] + HIGH + 0.10], 0.14);
        }
    }
}
/// The top of a tier. 1: a low parapet round a terrace; 2: the last one, a frieze between two bands; 3: a tall one of blind arches.
fn crown(k: &mut Kit, p: &Plan, f: i32, kind: u8) {
    let z = k.z(f);
    let y = band(k, p, z - 0.16, false);
    let high = match kind { 1 => 0.70, 2 => 1.55, _ => 3.0 };
    k.roof(&p.ring, z, y + high - z, "Wall", "Stone", "Roof", kind == 1);
    // (its round corners, as smooth as the walls under them)
    for (all, _) in &p.turns { for s in &p.ss[all.clone()] { k.quad(s, "Curve", s.span(0.006), [y, y + high - 0.02], 0.006) } }
    if kind == 1 { return }
    // its coping is a band as heavy as the others
    let t = y + high - 0.26;
    k.ledge(&p.ss, "Stone", t, 0.0, &[[0.28, 0.20], [0.16, 0.30]]);
    if !k.m.mid() { return }
    for (s, _) in p.ss.iter().zip(&p.open).filter(|s| *s.1) { for u in openings(s) {
        if kind == 3 { blind(k, s, u, [y + 0.02, t - 0.30]) } else if k.m.near() { k.quad(s, "Panel", [u[0] + 0.1, u[1] - 0.1], [y + 0.42, t - 0.40], 0.012) }
    } }
    for (_, on) in &p.turns {
        let on = &p.ss[on.clone()];
        if on.is_empty() { continue }
        if kind == 3 { bent(k, on, "Panel", [y + 0.02, t - 0.30], on.iter().map(|s| s.l).sum::<f64>() * 0.5, 0.02) } else if k.m.near() { bent(k, on, "Panel", [y + 0.42, t - 0.40], 0.0, 0.02) }
    }
}
/// The line of a flat or round arch over `u` that rises `up` to `top`, `r` outside its edge, in `n` pieces.
fn curve(u: V2, top: f64, up: f64, r: f64, n: usize) -> Vec<V2> {
    let h = (u[1] - u[0]) / 2.0;
    let big = (h * h + up * up) / (2.0 * up);
    let t = (h / big).min(1.0).asin();
    (0..=n).map(|i| { let a = -t + 2.0 * t * i as f64 / n as f64; [(u[0] + u[1]) / 2.0 + (big + r) * a.sin(), top - big + (big + r) * a.cos()] }).collect()
}
/// A ring of stone round an arch, `t` wide.
#[allow(clippy::too_many_arguments)]
fn ring(k: &mut Kit, s: &Side, mat: &str, u: V2, top: f64, up: f64, t: f64, w: f64) {
    if !k.m.mid() || up <= 0.0 { return }
    let n = k.m.pick(12, 6, 4);
    let (i, o) = (curve(u, top, up, 0.0, n), curve(u, top, up, t, n));
    for j in 0..n { k.m.quad(mat, s.at(i[j][0], w, i[j][1]), s.at(i[j + 1][0], w, i[j + 1][1]), s.at(o[j + 1][0], w, o[j + 1][1]), s.at(o[j][0], w, o[j][1])) }
}
/// A blind arch: a dark panel sunk in the brick, drawn in front of the parapet.
fn blind(k: &mut Kit, s: &Side, u: V2, z: V2) {
    let (r, c, n) = ((u[1] - u[0]) / 2.0, (u[0] + u[1]) / 2.0, k.m.pick(10, 4, 4));
    let mut q = vec![s.at(u[0], 0.012, z[0]), s.at(u[1], 0.012, z[0])];
    for i in 0..=n { let a = std::f64::consts::PI * i as f64 / n as f64; q.push(s.at(c + r * a.cos(), 0.012, z[1] - r + r * a.sin())) }
    k.m.poly("Panel", &q);
}
/// What stands between the piers of a street front: openings two bays wide, all alike, round the one in the middle (one bay for a
/// door or three, where their number is odd; without a door three of three), and which one is the door of the house.
fn wide(s: &Side) -> Vec<(V2, bool)> {
    let o = openings(s);
    let n = o.len();
    let front = s.main() && s.o[0].abs() < 0.01;
    let take: Vec<usize> = if n <= 3 { vec![1; n] } else if n % 2 == 0 { vec![2; n / 2] } else if n == 5 && !front { vec![1, 3, 1] } else if n % 4 == 1 && !front { let r = (n - 9) / 4; [vec![2; r], vec![3; 3], vec![2; r]].concat() } else { let c = if n % 4 == 1 { 1 } else { 3 }; let r = (n - c) / 4; [vec![2; r], vec![c], vec![2; r]].concat() };
    let door = if front { if n == 2 { 0 } else { take.len() / 2 } } else { usize::MAX };
    let mut i = 0;
    take.iter().enumerate().map(|(j, t)| { let u = [o[i][0], o[i + t - 1][1]]; i += t; (u, j == door) }).collect()
}
/// The rust brick floors at the street. 1: a lobby two floors tall; 2: shops with awnings under a row of wide windows; 3: shops
/// under arches two floors tall.
fn foot(k: &mut Kit, p: &Plan, ground: u8, base: i32) {
    let (w, top) = (OUT, k.z(base) - 0.30);
    let two = base > 1;
    let joined = two && ground != 2;
    let (low, up, head) = (if joined { GH - 0.50 } else { GH - 0.72 }, GH + if joined { 0.20 } else { 0.62 }, top - 0.42);
    let win = Win { panes: Panes::Leaves(2), frame: "Metal", deep: 0.42, bar: 0.085, sill: "Stone", ..WIN };
    let shop = Shop { frame: "Metal", foot: "Granite", board: if ground == 1 { "" } else { "Board" }, awning: if ground == 2 { "Awning" } else { "" }, deep: 0.42, pane: 1.5, ..SHOP };
    for (all, on) in &p.turns { corner(k, &p.ss[all.clone()], &p.ss[on.clone()], ground, joined, [low, up, head, top]) }
    for (s, _) in p.ss.iter().zip(&p.open).filter(|s| *s.1) {
        let span = s.span(w);
        // a foot of granite (too low to see from afar)
        let plinth = |k: &mut Kit, u: V2, end: [bool; 2]| { if k.m.l == 2 { return } let o = w + 0.05; let q = [if end[0] { s.u0(o) } else { u[0] }, if end[1] { s.u1(o) } else { u[1] }]; k.quad(s, "Granite", q, [0.0, 0.55], o); if k.m.near() { k.strip(s, "Granite", Some(q), w, o, 0.55, true) } };
        if !s.street() {
            let rows = [vec![[1.3, 3.9]], k.rows(1, base, 0.86, 2.6)].concat();
            k.windows(s, &Grid { mat: "Base", u: span, z: [0.0, top], w, cols: &openings(s), rows: &rows, win: &Win { panes: Panes::Part(0.64), deep: 0.34, bar: 0.065, ..win }, ..GRID });
            plinth(k, span, [true; 2]);
            continue;
        }
        let all = wide(s);
        let sill = |door: bool| if door || ground != 1 { 0.0 } else { 0.70 };
        let arch = |u: V2| if ground == 3 { ((u[1] - u[0]) * 0.5).min(if two { 1.5 } else { 0.7 }) } else { 0.0 };
        let mut holes: Vec<Hole> = vec![];
        for (u, door) in &all {
            if joined { holes.push(Hole { u: *u, z: [sill(*door), head], arch: arch(*u) }) } else { holes.push(hole(*u, sill(*door), low)); if two { holes.push(hole(*u, up, head)) } }
        }
        k.panel(s, "Base", span, [0.0, top], w, &holes);
        for (i, (u, door)) in all.iter().enumerate() {
            let wide = u[1] - u[0];
            if sill(*door) > 0.6 { plinth(k, *u, [false; 2]) }
            let leaves = (wide / 1.25).round().clamp(1.0, 6.0) as u8;
            // the ground floor
            if *door {
                k.entrance(s, &hole(*u, 0.0, low), w, "Base", &Entry { frame: "Metal", cover: Cover::None, lamps: false, ..ENTRY });
                // (a canopy that reaches over the piers beside a narrow door)
                let past = ((3.9 - wide) / 2.0).clamp(0.4, 1.0);
                k.marquee(s, [(u[0] - past).max(0.1), (u[1] + past).min(s.l - 0.1)], w, (low - 0.55).min(3.4), 1.45, 0.38, "Metal");
                if !k.m.near() { k.cheeks(s, "Base", *u, [w - 0.42, w], [0.0, low]) }
            } else if ground == 1 { k.win(s, &hole(*u, sill(false), low), w, "Base", &Win { panes: Panes::Leaves(leaves), glass: "Lobby", ..win }) }
            else { k.shop(s, &hole(*u, 0.0, low), w, "Base", &shop, if wide > 2.4 || i % 2 == 0 { Some(if i * 2 < all.len() { 0.22 } else { 0.78 }) } else { None }) }
            if !two { continue }
            // the floor over it, with a panel of metal between the two
            if joined {
                k.quad(s, "Metal", *u, [low, up], w - 0.14);
                if k.m.mid() { k.strip(s, "Metal", Some(*u), w - 0.44, w - 0.14, up, true); k.cheeks(s, "Base", *u, [w - 0.44, w], [low, up]) }
                if k.m.near() { for y in [low + 0.10, up - 0.16] { k.bx(s, "Metal", *u, [w - 0.14, w - 0.09], [y, y + 0.06], "klr") } }
            }
            if joined && ground == 3 { ring(k, s, "Stone", *u, head, arch(*u), 0.22, w + 0.03) }
            k.win(s, &Hole { u: *u, z: [up, head], arch: if joined { arch(*u) } else { 0.0 } }, w, "Base", &Win { panes: Panes::Leaves(leaves), sill: if joined { "" } else { "Stone" }, glass: if ground == 1 { "Lobby" } else { "Glass" }, ..win });
        }
        // the piers stand on the granite
        let mut x = f64::NAN;
        for u in all.iter().map(|a| a.0).chain([[f64::NAN; 2]]) { let q = [if x.is_nan() { span[0] } else { x }, if u[0].is_nan() { span[1] } else { u[0] }]; plinth(k, q, [x.is_nan(), u[0].is_nan()]); x = u[1] }
        if k.m.near() { if let Some((u, _)) = all.iter().find(|a| a.1) { k.lamps(s, &[u[0] - 0.42, u[1] + 0.42], w, 2.2) } }
    }
}
/// A round corner of the street floors: a bent shop window on a foot of granite, and over it one more, or both as one.
fn corner(k: &mut Kit, all: &[Side], on: &[Side], ground: u8, joined: bool, [low, up, head, top]: [f64; 4]) {
    let (w, deep, foot) = (OUT, 0.42, 0.62);
    let on = if on.iter().any(|s| s.street()) { on } else { &on[..0] };
    let wide = on.iter().map(|s| s.l).sum::<f64>();
    let arch = if ground == 3 { (wide * 0.5).min(if joined { 1.5 } else { 0.7 }) } else { 0.0 };
    let h = |z0: f64, z1: f64, arch: f64| Hole { u: [0.0, wide], z: [z0, z1], arch };
    let holes = if on.is_empty() { vec![] } else if joined { vec![h(foot, head, arch)] } else if head > up { vec![h(foot, low, 0.0), h(up, head, 0.0)] } else { vec![h(foot, low, 0.0)] };
    turn(k, all, on, ["BaseCurve", "Base"], [0.0, top], w, deep, &holes);
    if k.m.mid() { bent(k, all, "Granite", [0.0, 0.55], 0.0, w + 0.05); if k.m.near() { for s in all { k.strip(s, "Granite", None, w, w + 0.05, 0.55, true) } } }
    let back = w - deep;
    for (i, h) in holes.iter().enumerate() {
        bent(k, on, if ground == 1 || i == 0 { "Lobby" } else { "Glass" }, h.z, 0.0, back);
        if joined { bent(k, on, "Metal", [low, up], 0.0, w - 0.14); if k.m.mid() { for s in on { k.strip(s, "Metal", None, back, w - 0.14, up, true) } } }
        if !k.m.near() { continue }
        let f = back + 0.03;
        for (j, s) in on.iter().enumerate() {
            let u = s.span(f);
            if j == 0 { k.quad(s, "Metal", [u[0], u[0] + 0.09], h.z, f) }
            k.quad(s, "Metal", [u[1] - if j + 1 == on.len() { 0.09 } else { 0.035 }, u[1]], h.z, f);
            if j > 0 { k.quad(s, "Metal", [u[0], u[0] + 0.035], h.z, f) }
            for y in [h.z[0], h.z[1] - 0.09] { k.quad(s, "Metal", u, [y, y + 0.09], f + 0.005) }
            if ground != 1 && i == 0 { k.quad(s, "Metal", u, [2.95, 3.05], f + 0.005) }
            if joined { for y in [low + 0.10, up - 0.16] { k.quad(s, "Metal", s.span(w - 0.09), [y, y + 0.06], w - 0.09) } }
        }
    }
}
