//! BRICK ARCH APARTMENTS, after 65 Franklin Street, New York, 2025: a corner block of pinkish brick on tall round arches with
//! dark shop glass, over them narrow windows in pairs between brick piers, two floors at a time with dark brown metal between
//! the floors. Round arches come back in two places only: where the main block ends, and at the roof. Shapes: a shallow step
//! back from the streets at some three quarters; one sheer block; a cut street corner under a low last step.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.0;
const FL: f64 = 3.35;
/// from pier to pier, how wide a pier is and how far it stands out, and the slim one between two windows
const PITCH: f64 = 4.5;
const PIER: f64 = 1.02;
const OUT: f64 = 0.20;
const SLIM: f64 = 0.44;
const DEEP: f64 = 0.42;
/// how high the metal between two floors stands over the upper one
const SILL: f64 = 0.60;

/// What some floors of a block look like: wide windows between terracotta panels; pairs of tall windows; the same under round
/// arches; one wide flat arch to a bay; one great round arch to a bay, two floors tall.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind { Clay, Pairs, Round, Flat, Great }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.52, lot.d / 2.0 - 0.52, lot.floors as i32);
    let slim = hw.min(hd) * 2.0;
    let base = if n >= 6 { 2 } else { 1 };
    k.foot(base);
    // how many floors stand back
    let up = match lot.shape { 1 if n >= 9 && slim > 8.6 && !lot.step() => ((n as f64 * 0.27).round() as i32).max(3), 3 if n >= 8 && slim > 8.6 && !lot.step() => if n >= 24 { 4 } else { 3 }, _ => 0 };
    let main = n - up;
    let cut = if lot.shape == 3 && slim > 9.5 { (slim * 0.17).clamp(2.3, 3.7) } else { 0.0 };
    let r = [-hw, -hd, hw, hd];
    let ring = block(r, cut);
    let ss = sides(&ring);
    let z = foot(&mut k, &ss, lot.ground, base);
    block_of(&mut k, &ss, z, &ranks(base, main, base > 1, up == 0));
    crown(&mut k, &ring, &ss, main, up == 0);
    k.area(&ring, main);
    if up > 0 {
        // it stands back from the two streets, and hardly at the back
        let (i, j) = if lot.shape == 1 { ((slim * 0.06).clamp(1.2, 1.5), (slim * 0.04).clamp(0.9, 1.1)) } else { ((slim * 0.07).clamp(1.2, 1.9), (slim * 0.05).clamp(0.9, 1.4)) };
        // (as many bays over the step as under it, where the lot lets it be: the piers go on)
        let most = ss.iter().filter(|s| s.l > 6.0 && !s.cut()).map(|s| { let (n, _, _) = bays(s); s.l - 1.27 - PITCH * (n as f64 - 0.5) }).fold(f64::MAX, f64::min);
        let i = if most > 2.0 { i.min(most - j) } else { i };
        // (the plain step is the same at both ends of the front, so the top stands in the middle of the block under it)
        let (a, c) = if lot.shape == 1 { let e = i.min((slim * 0.075).clamp(0.9, 1.2)).min((most / 2.0).max(0.9)); (e, e) } else { (j, i) };
        let ring = block([r[0] + a, r[1] + i, r[2] - c, r[3] - j], if cut > 0.0 { cut } else { 0.0 });
        let ss = sides(&ring);
        let z = k.z(main);
        block_of(&mut k, &ss, z, &ranks(main, n, false, true));
        crown(&mut k, &ring, &ss, n, true);
        k.area(&ring, up);
    }
    k.info
}
/// Which floors are what: `foot`, the first stands on the street level; `roof`, the last is under the roof.
fn ranks(f0: i32, f1: i32, foot: bool, roof: bool) -> Vec<(Range<i32>, Kind)> {
    let (mut a, mut b, mut v, mut end) = (f0, f1, vec![], vec![]);
    let n = f1 - f0;
    if n <= 0 { return v }
    if roof {
        let t = if n >= 3 { 2 } else { 1 };
        end.push((b - t..b, if t == 2 { Kind::Great } else { Kind::Flat }));
        b -= t;
        if n >= 9 { end.push((b - 2..b, Kind::Round)); b -= 2 }
    } else if n >= 4 { end.push((b - 1..b, Kind::Flat)); end.push((b - 3..b - 1, Kind::Round)); b -= 3 }
    if foot && b - a >= 3 { v.push((a..a + 1, Kind::Clay)); a += 1 }
    // (two floors at a time; the lowest are three where one would be left over)
    if (b - a) % 2 == 1 && b - a > 1 { v.push((a..a + 3, Kind::Pairs)); a += 3 }
    while a < b { let t = 2.min(b - a); v.push((a..a + t, Kind::Pairs)); a += t }
    v.extend(end.into_iter().rev());
    v
}
/// The bays of a wall: how many, how wide, and the solid brick at its ends.
fn bays(s: &Side) -> (usize, f64, f64) {
    let e = if s.cut() { 0.30 } else { PIER * 0.62 };
    let n = round_even((s.l - 2.0 * e) / PITCH).max(1.0) as usize;
    (n, (s.l - 2.0 * e) / n as f64, e)
}
fn piers(s: &Side) -> Vec<V2> {
    let (n, b, e) = bays(s);
    let h = PIER / 2.0;
    (0..=n).map(|i| { let u = e + b * i as f64; if i == 0 { [s.u0(OUT), e + h] } else if i == n { [s.l - e - h, s.u1(OUT)] } else { [u - h, u + h] } }).collect()
}
/// what is open between two piers
fn wide(s: &Side) -> Vec<V2> { let (n, b, e) = bays(s); let h = PIER / 2.0 + 0.06; (0..n).map(|i| { let u = e + b * i as f64; [u + h, u + b - h] }).collect() }
/// the windows of a row: two to a bay on the streets, three in a very wide one, a single one behind
fn pairs(s: &Side) -> Vec<V2> {
    let w = wide(s);
    let one = w[0][1] - w[0][0];
    if s.street() && one > 2.2 { split(&w, if one > 4.6 { 3 } else { 2 }, SLIM) } else { w.iter().map(|c| { let (m, h) = ((c[0] + c[1]) / 2.0, (one / 2.0).min(0.85)); [m - h, m + h] }).collect() }
}
/// An opening's arch `r` outside its edge, in `n` pieces from left to right.
fn arc(h: &Hole, n: usize, r: f64) -> Vec<V2> {
    let (w, a) = (h.w() / 2.0, h.arch.min(h.w() / 2.0));
    let big = (w * w + a * a) / (2.0 * a);
    let t = (w / big).min(1.0).asin();
    (0..=n).map(|i| { let q = -t + 2.0 * t * i as f64 / n as f64; [h.mid() + (big + r) * q.sin(), h.z[1] - big + (big + r) * q.cos()] }).collect()
}
/// the pieces `Kit::panel` cuts its arches in
fn pieces(k: &Kit) -> usize { k.m.pick(12, 6, 4) }

/// The walls of a block over the street level: `z` where they start, `v` its floors from the lowest up.
fn block_of(k: &mut Kit, ss: &[Side], z: f64, v: &[(Range<i32>, Kind)]) {
    if v.is_empty() { return }
    let end = k.z(v[v.len() - 1].0.end);
    for s in ss {
        if k.m.l == 2 { afar(k, s, z, v); continue }
        if k.m.near() {
            let mut y = z;
            for (f, kind) in v { let to = k.z(f.end); rank(k, s, [y, to], f.clone(), *kind); y = to }
        } else { middle(k, s, z, v) }
        for u in piers(s) { k.pier(s, "Wall", u, [0.0, OUT], [z, end], false) }
        // a course of bricks on end between two groups of floors
        for (f, kind) in &v[1..] {
            let (y, w) = (k.z(f.start), wide(s));
            if *kind == Kind::Flat { continue }
            for c in &w { if k.m.near() { k.bx(s, "Trim", [c[0] - 0.06, c[1] + 0.06], [0.0, 0.07], [y - 0.06, y + 0.24], "kblr") } else { k.quad(s, "Trim", [c[0] - 0.06, c[1] + 0.06], [y - 0.06, y + 0.24], 0.03) } }
        }
    }
}
/// Some floors of one wall between two heights.
fn rank(k: &mut Kit, s: &Side, z: V2, f: Range<i32>, kind: Kind) {
    let street = s.street();
    let last = k.z(f.end);
    match kind {
        Kind::Flat if street => {
            for (own, c) in shares(s) { great(k, s, "Wall", own, z, 0.0, &Hole { u: [c[0] + 0.10, c[1] - 0.10], z: [z[0].max(k.z(f.start)) + 0.75, last - 0.42], arch: ((c[1] - c[0]) * 0.30).min(1.15) }, &[[k.z(f.start) + 0.75, last - 0.42]], DEEP, "Glass", 0.0) }
        }
        Kind::Great if street => {
            let rows = k.rows(f.start, f.end, 0.80, 2.95);
            for (own, c) in shares(s) { let r = (c[1] - c[0]) / 2.0 - 0.14; great(k, s, "Wall", own, z, 0.0, &Hole { u: [c[0] + 0.14, c[1] - 0.14], z: [k.z(f.start) + 0.55, last - 0.45], arch: r.min(2.3) }, &rows, 0.70, "Glass", 0.0) }
        }
        _ => {
            let clay = kind == Kind::Clay && street;
            let round = kind == Kind::Round && street;
            let holes = tall(k, s, z[0], &f, kind);
            let (head, half) = (holes[0].z[1], holes[0].w() / 2.0);
            k.panel(s, "Wall", s.span(0.0), z, 0.0, &holes);
            for h in &holes {
                let back = -DEEP;
                recess(k, s, "Wall", h, 0.0, back);
                k.quad(s, "Panel", h.u, h.z, back);
                k.bx(s, "Stone", [h.u[0] - 0.07, h.u[1] + 0.07], [0.0, 0.07], [h.z[0] - 0.14, h.z[0]], "bk");
                // the terracotta beside the glass of the first floor
                let glass = if clay { let t = (h.w() * 0.17).min(0.62); for u in [[h.u[0], h.u[0] + t], [h.u[1] - t, h.u[1]]] { k.bx(s, "Clay", u, [back, back + 0.16], h.z, "kbt") } [h.u[0] + t, h.u[1] - t] } else { h.u };
                for i in f.clone() {
                    let y = [if i == f.start { h.z[0] + 0.08 } else { k.z(i) + SILL + 0.06 }, if i + 1 == f.end { head - 0.06 } else { k.z(i) + 2.88 }];
                    k.next();
                    for u in if clay { split(&[[glass[0] + 0.07, glass[1] - 0.07]], 2, 0.09) } else { vec![[glass[0] + 0.07, glass[1] - 0.07]] } {
                        // (a light over the leaf that opens)
                        let t = y[1] - if round && i + 1 == f.end { half + 0.02 } else { 0.62 };
                        if street { k.pane(s, "Glass", u, [y[0], t - 0.035], back + 0.03, 0.0); k.pane(s, "Glass", u, [t + 0.035, y[1]], back + 0.03, 0.0) } else { k.pane(s, "Glass", u, y, back + 0.03, 0.0) }
                    }
                    // the metal between two floors stands out from the glass, with a rail along its top
                    if i > f.start && street { k.bx(s, "Panel", h.u, [back, back + 0.13], [k.z(i) - 0.36, k.z(i) + SILL], "klrb"); if k.lean < 2 { k.bx(s, "Iron", h.u, [back + 0.20, back + 0.25], [k.z(i) + 1.02, k.z(i) + 1.08], "klrb"); k.bx(s, "Iron", h.u, [back + 0.20, back + 0.24], [k.z(i) + 0.90, k.z(i) + 0.93], "klrb") } }
                }
            }
        }
    }
}
/// The tall openings of a rank.
fn tall(k: &Kit, s: &Side, z: f64, f: &Range<i32>, kind: Kind) -> Vec<Hole> {
    let cols = if kind == Kind::Clay && s.street() { wide(s) } else { pairs(s) };
    let round = kind == Kind::Round && s.street();
    let half = (cols[0][1] - cols[0][0]) / 2.0;
    cols.iter().map(|u| Hole { u: *u, z: [k.z(f.start).max(z) + 0.58, k.z(f.end) - if round { 0.46 } else { 0.44 }], arch: if round { half } else { 0.0 } }).collect()
}
/// One wall of a block from the middle distance: the same openings, cut in one piece of wall wherever they stand over each
/// other, before one sheet of glass with bands of black metal between the floors.
fn middle(k: &mut Kit, s: &Side, z: f64, v: &[(Range<i32>, Kind)]) {
    let wide = |kind: Kind| s.street() && matches!(kind, Kind::Flat | Kind::Great);
    let clay = |kind: Kind| s.street() && kind == Kind::Clay;
    let (mut y, mut i) = (z, 0);
    while i < v.len() {
        let mut j = i + 1;
        if wide(v[i].1) { rank(k, s, [y, k.z(v[i].0.end)], v[i].0.clone(), v[i].1) } else {
            while j < v.len() && !wide(v[j].1) && !clay(v[i].1) { j += 1 }
            let to = k.z(v[j - 1].0.end);
            let mut all = vec![];
            for (n, (f, kind)) in v[i..j].iter().enumerate() {
                let holes = tall(k, s, if n == 0 { y } else { 0.0 }, f, *kind);
                // (the metal between two floors goes along the whole wall: brick hides it between the windows)
                let across = [holes[0].u[0], holes[holes.len() - 1].u[1]];
                for f in f.start + 1..f.end { k.quad(s, "Panel", across, [k.z(f) - 0.42, k.z(f) + SILL + 0.04], 0.05 - DEEP) }
                if clay(*kind) { for h in &holes { let t = (h.w() * 0.17).min(0.62); for u in [[h.u[0], h.u[0] + t], [h.u[1] - t, h.u[1]]] { k.quad(s, "Clay", u, h.z, 0.10 - DEEP) } } }
                all.extend(holes);
            }
            k.panel(s, "Wall", s.span(0.0), [y, to], 0.0, &all);
            let (_, bay, e) = bays(s);
            k.glazing(s, "Glass", [e, s.l - e], [y, to], -DEEP, bay);
            for h in &all {
                k.cheeks(s, "Wall", h.u, [-DEEP, 0.0], h.z);
                k.strip(s, "Stone", Some(h.u), -DEEP, 0.07, h.z[0], true);
                if s.street() { k.quad(s, "Stone", [h.u[0] - 0.07, h.u[1] + 0.07], [h.z[0] - 0.14, h.z[0]], 0.07) }
            }
        }
        y = k.z(v[j - 1].0.end);
        i = j;
    }
}
/// each bay of a wall: the piece of wall it owns, and its opening
fn shares(s: &Side) -> Vec<(V2, V2)> {
    let w = wide(s);
    let n = w.len();
    w.iter().enumerate().map(|(i, c)| ([if i == 0 { s.u0(0.0) } else { (w[i - 1][1] + c[0]) / 2.0 }, if i + 1 == n { s.u1(0.0) } else { (c[1] + w[i + 1][0]) / 2.0 }], *c)).collect()
}
/// The sides, the top and the foot of an opening in a wall `w` out, back to `back`.
fn recess(k: &mut Kit, s: &Side, mat: &str, h: &Hole, w: f64, back: f64) {
    let spring = h.z[1] - h.arch.min(h.w() / 2.0);
    k.cheeks(s, mat, h.u, [back, w], [h.z[0], spring]);
    if h.arch > 0.0 { for p in arc(h, pieces(k), 0.0).windows(2) { k.m.quad(mat, s.at(p[1][0], w, p[1][1]), s.at(p[0][0], w, p[0][1]), s.at(p[0][0], back, p[0][1]), s.at(p[1][0], back, p[1][1])) } } else { k.strip(s, mat, Some(h.u), back, w, h.z[1], false) }
    if h.z[0] > 0.01 && h.z[0] < GH - 0.6 || h.z[0] > GH { k.strip(s, "Stone", Some(h.u), back, w, h.z[0], true) }
}
/// One wide arch in a piece of wall `u` between two heights: a ring of brick set a hand's breadth behind the wall, a deep
/// opening, and metal and glass in it on the floors `rows`. `low`: from where up it is glazed (what is under is a shop's).
#[allow(clippy::too_many_arguments)]
fn great(k: &mut Kit, s: &Side, mat: &str, u: V2, z: V2, w: f64, h: &Hole, rows: &[V2], deep: f64, glass: &str, low: f64) {
    let near = k.m.near();
    let (ring, step) = (0.24, 0.12);
    let (back, low) = (w - deep, h.z[0].max(low));
    let n = pieces(k);
    let arch = h.arch.min(h.w() / 2.0);
    let spring = h.z[1] - arch;
    if near {
        // the wall has a larger hole; the ring of bricks round the opening lies in it
        let (i, o) = (arc(h, n, 0.0), arc(h, n, ring));
        let flat = o[0][1] - spring;
        let big = Hole { u: [h.u[0] - ring, h.u[1] + ring], z: [h.z[0], h.z[1] + ring], arch: 0.0 };
        k.panel(s, mat, u, z, w, &[big]);
        // (the corners over the ring, and its own edge)
        for (x, p) in [(big.u[0], &o[..=n / 2]), (big.u[1], &o[n / 2..])] {
            let mut q = vec![s.at(x, w, big.z[1])];
            if x < h.u[0] { q.push(s.at(x, w, spring + flat)) }
            q.extend(p.iter().map(|p| s.at(p[0], w, p[1])));
            if x > h.u[1] { q.push(s.at(x, w, spring + flat)) }
            q.dedup_by(|a, b| dot(sub(*a, *b), sub(*a, *b)) < 1e-6);
            k.m.poly(mat, &q);
        }
        let f = w - step;
        k.cheeks(s, mat, big.u, [f, w], [h.z[0], spring + flat]);
        for (x, y) in [(big.u[0], o[0][0]), (o[n][0], big.u[1])] { if y - x > 0.01 { k.strip(s, mat, Some([x, y]), f, w, spring + flat, false) } }
        for p in o.windows(2) { k.m.quad(mat, s.at(p[1][0], w, p[1][1]), s.at(p[0][0], w, p[0][1]), s.at(p[0][0], f, p[0][1]), s.at(p[1][0], f, p[1][1])) }
        for j in 0..n { k.m.quad("Trim", s.at(i[j][0], f, i[j][1]), s.at(i[j + 1][0], f, i[j + 1][1]), s.at(o[j + 1][0], f, o[j + 1][1]), s.at(o[j][0], f, o[j][1])) }
        for q in [[big.u[0], h.u[0]], [h.u[1], big.u[1]]] { k.quad(s, mat, q, [h.z[0], spring], f) }
        // (where a flat arch is part of a larger circle its ring starts inside the corner)
        for (a, b, l) in [(o[0], i[0], true), (o[n], i[n], false)] { if flat > 0.01 { let e = if l { big.u[0] } else { big.u[1] }; let q = [s.at(e, f, spring), s.at(b[0], f, spring), s.at(a[0], f, a[1]), s.at(e, f, a[1])]; if l { k.m.poly(mat, &q) } else { k.m.poly(mat, &[q[1], q[0], q[3], q[2]]) } } }
        if h.z[0] > 0.01 { k.strip(s, "Stone", Some(big.u), f, w, h.z[0], true) }
        recess(k, s, mat, &Hole { z: [low, h.z[1]], ..*h }, f, back);
        // (over a shop: the top of its black frame, a little above the shop's own)
        if low > h.z[0] { k.strip(s, "Door", Some(h.u), back, f, low + 0.02, true) }
        if h.z[0] > 0.01 { k.bx(s, "Stone", [big.u[0] - 0.05, big.u[1] + 0.05], [w, w + 0.08], [h.z[0] - 0.16, h.z[0]], "bk") }
    } else {
        k.panel(s, mat, u, z, w, &[*h]);
        // (square behind its arch: the sides go up to the top, or one looks past them)
        k.cheeks(s, mat, h.u, [back, w], [low, h.z[1]]);
        k.strip(s, mat, Some(h.u), back, w, h.z[1], false);
        if h.z[0] > 0.01 { k.strip(s, "Stone", Some(h.u), back, w, h.z[0], true); k.quad(s, "Stone", [h.u[0] - 0.2, h.u[1] + 0.2], [h.z[0] - 0.18, h.z[0]], w + 0.02) }
    }
    // metal, black at the street, and the glass of every floor in it
    let metal = if mat == "Base" { "Door" } else { "Panel" };
    k.quad(s, metal, h.u, [low, h.z[1]], back);
    let parts = if near { ((h.w() / 1.15).round() as usize).max(2) } else { 1 };
    for (i, r) in rows.iter().enumerate() {
        let r = [r[0].max(low + 0.08), if i + 1 == rows.len() { h.z[1] - 0.05 } else { r[1] }];
        if r[1] - r[0] < 0.4 { continue }
        k.next();
        for u in split(&[[h.u[0] + 0.08, h.u[1] - 0.08]], parts, 0.09) {
            let y = r[1].min(spring - 0.05);
            if near && i + 1 == rows.len() && arch > 1.0 && y - r[0] > 0.6 { k.pane(s, glass, u, [r[0], y], back + 0.03, 0.0); k.pane(s, glass, u, [y + 0.09, r[1]], back + 0.03, 0.0) } else { k.pane(s, glass, u, r, back + 0.03, 0.0) }
        }
        if near && i > 0 { k.bx(s, metal, h.u, [back, back + 0.12], [rows[i - 1][1] + 0.05, r[0] - 0.05], "klr") }
    }
}
/// An arch from far away: the two corners of a square opening cut off. `r`: how high the arch is.
fn corners(k: &mut Kit, s: &Side, mat: &str, u: V2, top: f64, r: f64, w: f64) {
    let (x, y) = ((u[1] - u[0]) * 0.29, r * 0.59);
    k.m.poly(mat, &[s.at(u[0], w, top), s.at(u[0], w, top - y), s.at(u[0] + x, w, top)]);
    k.m.poly(mat, &[s.at(u[1], w, top), s.at(u[1] - x, w, top), s.at(u[1], w, top - y)]);
}
/// One wall of a block from far away: glass behind brick piers, with brick between two groups of floors and metal in them.
fn afar(k: &mut Kit, s: &Side, z: f64, v: &[(Range<i32>, Kind)]) {
    let end = k.z(v[v.len() - 1].0.end);
    let (w, one) = (wide(s), pairs(s));
    let cols: Vec<V2> = one.chunks(one.len() / w.len()).map(|c| [c[0][0], c[c.len() - 1][1]]).collect();
    let across = [cols[0][0], cols[cols.len() - 1][1]];
    let mut x = s.u0(0.0);
    for c in &cols { k.quad(s, "WallF", [x, c[0]], [z, end], 0.0); x = c[1] }
    k.quad(s, "WallF", [x, s.u1(0.0)], [z, end], 0.0);
    // (the slim pier between two windows, on the floors that have them in pairs)
    let of = |f: &(Range<i32>, Kind)| matches!(f.1, Kind::Pairs | Kind::Round);
    if let (Some(a), Some(b)) = (v.iter().find(|f| of(f)), v.iter().rev().find(|f| of(f))) {
        for c in one.windows(2).filter(|c| c[1][0] - c[0][1] < SLIM + 0.01) { k.quad(s, "WallF", [c[0][1], c[1][0]], [k.z(a.0.start).max(z), k.z(b.0.end)], 0.0) }
    }
    let mut y = z;
    for (f, kind) in v { for i in f.clone() {
        let first = i == f.start;
        let arch = match kind { Kind::Round if i + 1 == f.end => 0.30, Kind::Great if i + 1 == f.end => if s.street() { 0.05 } else { 0.62 }, Kind::Flat => 0.40, _ => 0.0 };
        let (a, b) = (k.z(i).max(z) + if first { 0.80 } else { SILL + 0.10 }, k.z(i) + if i + 1 == f.end { FL - 0.44 - arch } else { 2.88 });
        k.quad(s, if first { "WallF" } else { "Panel" }, across, [y, a], if first { 0.0 } else { -0.03 });
        if *kind == Kind::Great && i + 1 == f.end && s.street() { for c in &cols { corners(k, s, "WallF", *c, b, ((c[1] - c[0]) / 2.0).min(2.3), 0.0) } }
        y = b;
    } }
    k.quad(s, "WallF", across, [y, end], 0.0);
    // (from corner to corner, or one looks past its end along the wall)
    k.glazing(s, "Glass", s.span(-0.12), [z, end], -0.12, w[0][1] - w[0][0] + PIER);
}
/// The top of a block: courses of brick that lean out, a parapet, a coping of stone.
fn crown(k: &mut Kit, ring: &[V2], ss: &[Side], f: i32, last: bool) {
    let z = k.z(f);
    // (at the step hardly more than a line, so that the block goes on: the cornice is the roof's)
    let y = k.ledge(ss, "Trim", z, 0.0, if last { &[[0.16, OUT + 0.03], [0.16, OUT + 0.10], [0.16, OUT + 0.17]] } else { &[[0.14, OUT + 0.04]] });
    let high = if last { 1.55 } else { 1.0 };
    k.roof(ring, z, high, "Wall", "Stone", "Roof", !last);
    // the brick over the courses is as thick as the piers
    if k.m.mid() {
        for s in ss { k.quad(s, "Wall", s.span(OUT), [y, z + high - 0.10], OUT) }
        k.ledge(ss, "Stone", z + high - 0.10, 0.0, &[[if last { 0.24 } else { 0.18 }, OUT + if last { 0.09 } else { 0.04 }]]);
    }
}
/// The street floors: a tall round arch of brick to every bay. 1: a lobby; 2: shops; 3: one great hall with folding doors under
/// a long flat canopy.
fn foot(k: &mut Kit, ss: &[Side], ground: u8, base: i32) -> f64 {
    let (w, deep) = (OUT, 0.66);
    let zb = k.z(base) - 0.10;
    let y = GH - 0.55;
    for s in ss {
        let c = wide(s);
        if !s.street() {
            let cols: Vec<V2> = c.iter().map(|c| { let m = (c[0] + c[1]) / 2.0; [m - 0.8, m + 0.8] }).collect();
            let rows = [vec![[1.3, GH - 1.0]], k.rows(1, base, 0.75, 2.9)].concat();
            k.windows(s, &Grid { mat: if k.m.l == 2 { "BaseF" } else { "Base" }, u: s.span(w), z: [0.0, zb], w, cols: &cols, rows: &rows, win: &Win { panes: Panes::One, frame: "Panel", deep: DEEP, sill: "Stone", ..WIN }, ..GRID });
            continue;
        }
        let mid = if s.main() { c.len() / 2 } else { usize::MAX };
        let top = zb - 0.92;
        let n = c.len();
        for (i, c) in c.iter().enumerate() {
            let u = [if i == 0 { s.u0(w) } else { (wide(s)[i - 1][1] + c[0]) / 2.0 }, if i + 1 == n { s.u1(w) } else { (c[1] + wide(s)[i + 1][0]) / 2.0 }];
            let door = i == mid;
            let r = (c[1] - c[0]) / 2.0 - 0.06;
            let h = Hole { u: [c[0] + 0.06, c[1] - 0.06], z: [if ground == 1 && !door { 0.62 } else { 0.0 }, top], arch: if base > 1 { r.min(2.4) } else { r.min(0.95) } };
            let shop = ground > 1 && !door && base > 1;
            let rows = if base > 1 { vec![[if door { 3.72 } else { 0.70 }, y + 0.10], [GH + 0.30, top]] } else { vec![[if door { 3.6 } else { 0.70 }, top]] };
            if k.m.l == 2 {
                // (a dark opening, its arch as two cut corners, and the metal between the floors)
                let q = Hole { z: [0.0, top], arch: 0.0, ..h };
                k.panel(s, "BaseF", u, [0.0, zb], w, &[q]);
                corners(k, s, "BaseF", q.u, top, h.arch, w);
                k.pane(s, if ground == 1 || door { "Lobby" } else { "Shop" }, [q.u[0] - 0.2, q.u[1] + 0.2], [-0.3, q.z[1] + 0.2], w - 0.2, 0.0);
                if base > 1 { k.quad(s, "Door", q.u, [y - if shop { 0.5 } else { 0.0 }, GH + 0.25], w - 0.1) }
                if ground == 2 && shop { k.awning(s, [h.u[0] + 0.1, h.u[1] - 0.1], w, y - 0.45, 1.15, 0.62, "Awning") }
                continue;
            }
            great(k, s, "Base", u, [0.0, zb], w, &h, &rows, deep, if ground == 1 || door { "Lobby" } else { "Shop" }, if shop { y } else { 0.0 });
            if door { entry(k, s, &h, w, deep) }
            else if shop && ground == 2 { k.shop(s, &hole(h.u, 0.0, y), w - 0.12, "Base", &Shop { frame: "Door", foot: "Foot", board: "Board", awning: "Awning", deep: deep - 0.12, pane: 1.2, ..SHOP }, Some(if h.w() < 2.6 { 0.5 } else if i % 2 == 0 { 0.2 } else { 0.8 })) }
            else if shop { hall(k, s, &h, w, deep, y) }
            else if ground > 1 { k.door(s, [h.mid() - 0.55, h.mid() + 0.55], 0.0, 2.6, w - deep + 0.14, "Door", "Shop", 1); k.bx(s, "Board", h.u, [w - deep, w - deep + 0.14], [2.85, 3.35], "klr") }
        }
        if ground == 3 && k.m.mid() && base > 1 { k.marquee(s, [0.25, s.l - 0.25], w, y - 0.52, if s.cut() { 1.1 } else { 1.35 }, 0.24, "Door") }
        // the piers: a dark foot, and the stone the arches spring from
        let mut x = s.u0(w);
        for q in c.iter().map(|c| [c[0] - 0.18, c[1] + 0.18]).chain([[s.u1(w), 0.0]]) {
            let e = |u: f64, o: f64| if u < 0.0 { s.u0(o) } else if u > s.l { s.u1(o) } else { u };
            if k.m.mid() && q[0] > x { k.bx(s, "Foot", [e(x, w + 0.07), e(q[0], w + 0.07)], [w, w + 0.07], [0.0, 0.62], "kb") }
            x = q[1];
        }
        if k.m.near() && ground > 1 { for p in piers(s).iter().filter(|p| p[0] > 0.0 && p[1] < s.l) { k.lamps(s, &[(p[0] + p[1]) / 2.0], w, 3.0) } }
    }
    k.ledge(ss, "Stone", zb, 0.0, &[[0.18, OUT + 0.10], [0.18, OUT + 0.22]])
}
/// The way in: glass doors in a black frame, a flat canopy, lamps.
fn entry(k: &mut Kit, s: &Side, h: &Hole, w: f64, deep: f64) {
    let (back, half) = (w - deep, (h.w() / 2.0 - 0.10).min(1.40));
    let z = 3.65f64.min(h.z[1] - 0.6);
    k.doorway(s, h.mid(), half, back, z, 0.24, "Door");
    for u in [[h.u[0] + 0.06, h.mid() - half - 0.06], [h.mid() + half + 0.06, h.u[1] - 0.06]] { if u[1] - u[0] > 0.25 { k.pane(s, "Lobby", u, [0.25, z - 0.1], back + 0.03, 0.0) } }
    k.marquee(s, [h.u[0] - 0.30, h.u[1] + 0.30], w, z + 0.10, 1.40, 0.26, "Door");
}
/// The great hall behind an arch: glazed doors that fold away, with a board over them.
fn hall(k: &mut Kit, s: &Side, h: &Hole, w: f64, deep: f64, y: f64) {
    let back = w - deep;
    k.cheeks(s, "Base", h.u, [back, w - 0.12], [0.0, y]);
    if k.m.near() { for u in [[h.u[0] - 0.24, h.u[0]], [h.u[1], h.u[1] + 0.24]] { k.quad(s, "Base", u, [0.0, y], w - 0.12) } }
    let head = y - 0.62;
    k.bx(s, "Board", h.u, [back, back + 0.16], [head, y], "klr");
    let c = s.at(h.mid(), back + 0.175, (head + y) / 2.0);
    if h.w() > 2.0 { k.info.boards.push(crate::Board { x: c[0], y: c[1], z: c[2], face: s.face(), w: (h.w() - 0.4).min(5.0), h: 0.50 }) }
    k.quad(s, "Timber", h.u, [0.0, head], back);
    let n = ((h.w() / 0.95).round() as usize).max(2);
    let leaves = split(&[[h.u[0] + 0.05, h.u[1] - 0.05]], if k.m.near() { n } else { 1 }, 0.03);
    for u in &leaves {
        k.pane(s, "Shop", [u[0] + 0.10, u[1] - 0.10], [0.75, head - 0.12], back + 0.05, 0.0);
        if k.m.near() { k.bx(s, "Timber", [u[0] + 0.02, u[1] - 0.02], [back, back + 0.03], [0.05, 0.68], "kblr"); k.quad(s, "Timber", [u[0] + 0.10, u[1] - 0.10], [2.55, 2.63], back + 0.06) }
    }
    k.info.doors.push(s.p(h.mid(), 0.0));
}
