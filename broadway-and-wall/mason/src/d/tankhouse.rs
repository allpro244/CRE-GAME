//! TANK HOUSE APARTMENTS, after One Fifth Avenue, New York, 1927, and the towers of Central Park West: pale brick over three
//! floors of limestone, sash windows by ones and twos, thin ribs of brick from the base to over the roof, small terraces under
//! the top, none like the next, a low storey set in from the last of them, and on that a decorated house that hides the water
//! tanks; on a long lot it stands on a long storey of blind arches. Shapes: an eight-sided tank house between four buttresses;
//! a square one with an arcade and a low tiled roof; terraced shoulders beside a long low one.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 4.9;
const FL: f64 = 3.3;
const SILL: f64 = 0.78;
const HEAD: f64 = 2.66;
/// how far the limestone stands out in front of the brick; a rib: how wide and how far out
const OUT: f64 = 0.13;
const RIB: f64 = 0.32;
const RIB_OUT: f64 = 0.17;

/// A rectangle with all four corners cut, `c` along each side.
fn cuts(r: [f64; 4], c: f64) -> Vec<V2> { let [x0, y0, x1, y1] = r; vec![[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]] }
/// The square round `c`, `r` metres from its middle to its sides.
fn about(c: V2, r: f64) -> [f64; 4] { [c[0] - r, c[1] - r, c[0] + r, c[1] + r] }
fn eight(c: V2, r: f64) -> Vec<V2> { cuts(about(c, r), r * 0.5858) }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.45, lot.d / 2.0 - 0.45, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let base = if n >= 12 { 3 } else if n >= 5 { 2 } else { 1 };
    k.foot(base);
    let q = [-hw, -hd, hw, hd];
    // the terraces: which walls stand back at each, and by how much: west, south, east, north
    let set = cl(slim * 0.072, 0.85, 2.3);
    let over = n - base;
    let plan: Vec<[f64; 4]> = if lot.shape == 3 {
        // (the shoulders: one end of the block, then the other)
        let (long, much) = (hw >= hd, cl(hw.max(hd) * 0.10, 0.9, 5.0));
        [[1.0, 0.0, 0.0, 0.0], [1.0, 0.0, 1.2, 0.0], [2.0, 0.6, 1.2, 0.6]].iter().map(|t| { let t = [t[0] * much, t[1] * set, t[2] * much, t[3] * set]; if long { t } else { [t[1], t[0], t[3], t[2]] } }).collect()
    } else if slim < 14.0 {
        // (across a narrow lot hardly anything: the house on the roof needs the width)
        [[0.0, 0.0, 0.0, 1.0], [1.1, 1.1, 0.0, 1.0], [1.1, 1.1, if slim < 9.5 { 0.0 } else { 1.1 }, 1.9]].iter().map(|t| { let t = t.map(|v| v * set); if hd >= hw { t } else { [t[1], t[0], t[3], t[2]] } }).collect()
    } else {
        [[1.1, 0.0, 0.0, 1.0], [1.1, 1.1, 0.0, 1.0], [2.2, 1.1, 1.2, 1.9]].iter().map(|t| t.map(|v| v * set)).collect()
    };
    let most = if slim < 9.5 { 1 } else if slim < 13.0 { 2 } else { 3 };
    let tiers = if lot.under { 0 } else { (if n >= 14 { 3 } else if n >= 8 { 2 } else { 1 }).min(most).min((over - 2).max(0)) } as usize;
    // how many floors each has
    let each = |i: usize| -> i32 { if n >= 32 { [3, 2, 3][i % 3] } else if n >= 18 { [2, 1, 2][i % 3] } else { 1 } };
    let up: i32 = (0..tiers).map(each).sum();
    let main = n - up;

    let ring = block(q, 0.0);
    let ss = sides(&ring);
    foot(&mut k, &ss, lot.ground, base);
    let mut z = k.ledge(&ss, "Stone", k.z(base) - 0.36, 0.0, &[[0.14, OUT + 0.05], [0.16, OUT + 0.16], [0.12, OUT + 0.26]]);
    // the brick, with one course of stone about two thirds up
    let part = if main - base >= 9 { main - ((main - base) as f64 * 0.22).round().max(2.0) as i32 } else { main };
    for s in &ss { floors(&mut k, s, z, base..part, false) }
    if part < main { z = k.ledge(&ss, "Stone", k.z(part) - 0.08, 0.0, &[[0.16, RIB_OUT + 0.05], [0.14, RIB_OUT + 0.13]]); for s in &ss { floors(&mut k, s, z, part..main, true) } }
    k.area(&ring, main);
    let end = k.z(main);
    top(&mut k, &ring, &ss, end, 1.0, true);
    if lot.under { return k.info }
    let mut r = q;
    let mut f = main;
    for i in 0..tiers {
        // (the last of a few is the last of all)
        let t = plan[if lot.shape == 3 { i } else { (3 - tiers + i).min(2) }];
        r = [q[0] + t[0], q[1] + t[1], q[2] - t[2], q[3] - t[3]];
        let g = f + each(i);
        let ring = block(r, 0.0);
        let ss = sides(&ring);
        let z = k.z(f);
        for s in &ss { floors(&mut k, s, z, f..g, true) }
        let end = k.z(g);
        top(&mut k, &ring, &ss, end, 1.0, false);
        k.area(&ring, g - f);
        f = g;
    }
    let high = if lot.raised { f64::MAX } else { k.z(n) };
    house(&mut k, r, q, high, lot.shape, n);
    k.info.eaves = k.z(n);
    k.info
}

// ------------------------------------------------------------------------------------------------------------ walls
/// The bays of a street front: single windows and pairs in turn, a single one at each end. Its ends, and whether it is a pair.
fn bays(s: &Side) -> Vec<(V2, bool)> {
    let e = if s.l > 9.0 { 0.75 } else { 0.42 };
    let free = s.l - 2.0 * e;
    if !s.street() { let n = (free / 3.9).round().max(1.0) as usize; let one = free / n as f64; return (0..n).map(|i| ([e + one * i as f64, e + one * (i + 1) as f64], false)).collect() }
    let pair = |i: usize, n: usize| if n == 1 { free > 2.7 } else { i.min(n - 1 - i) % 2 == 1 };
    let wide = |i: usize, n: usize| if pair(i, n) { 4.35 } else { 2.95 };
    let sum = |n: usize| (0..n).map(|i| wide(i, n)).sum::<f64>();
    let n = (1..90).min_by(|a, b| (sum(*a) / free).ln().abs().total_cmp(&(sum(*b) / free).ln().abs())).unwrap();
    let k = free / sum(n);
    let mut x = e;
    (0..n).map(|i| { let u = [x, x + wide(i, n) * k]; x = u[1]; (u, pair(i, n)) }).collect()
}
/// The windows of one bay.
fn lights(b: &(V2, bool)) -> Vec<V2> {
    let (c, w) = ((b.0[0] + b.0[1]) / 2.0, b.0[1] - b.0[0]);
    if b.1 { let one = ((w - 1.15) / 2.0).clamp(0.45, 1.26); vec![[c - 0.14 - one, c - 0.14], [c + 0.14, c + 0.14 + one]] } else { let h = (w - 1.1).clamp(0.5, 1.36) / 2.0; vec![[c - h, c + h]] }
}
/// Where the ribs of a wall stand: at its corners, and on both sides of every pair of windows on a street.
fn ribs(s: &Side) -> Vec<V2> {
    let o = RIB_OUT;
    let mut v = vec![[s.u0(o), RIB + 0.06]];
    if s.l > 4.0 { for b in bays(s).iter().filter(|b| b.1) { let l = lights(b); let (x, y) = (l[0][0] - 0.16, l[1][1] + 0.16); if x - RIB > 0.6 { v.push([x - RIB, x]); v.push([y, y + RIB]) } } }
    v.push([s.l - RIB - 0.06, s.u1(o)]);
    v
}
/// Some floors of brick.
fn floors(k: &mut Kit, s: &Side, z0: f64, f: Range<i32>, rich: bool) { if !f.is_empty() { let rows = k.rows(f.start, f.end, SILL, HEAD); wall(k, s, [z0, k.z(f.end)], &rows, rich) } }
/// Two sashes high over the street: the frame is one sheet behind the glass, half as many triangles as bars in front of it.
fn sashes(k: &mut Kit, s: &Side, h: &Hole, deep: f64) {
    k.next();
    let end = -deep - 0.02;
    k.cheeks(s, "Wall", h.u, [end, 0.0], h.z);
    k.strip(s, "Wall", Some(h.u), end, 0.0, h.z[0], true);
    k.strip(s, "Wall", Some(h.u), end, 0.0, h.z[1], false);
    k.quad(s, "Frame", h.u, h.z, -deep);
    let (t, c) = (0.07, (h.z[0] + h.z[1]) / 2.0);
    k.pane(s, "Glass", h.u, h.z, 0.015 - deep, -t);
    k.quad(s, "Frame", [h.u[0] + t, h.u[1] - t], [c - t / 2.0, c + t / 2.0], 0.03 - deep);
}
/// A wall of brick with its windows in `rows`. `rich`: stone round the single windows of its last floor.
fn wall(k: &mut Kit, s: &Side, z: V2, rows: &[V2], rich: bool) {
    let (u, street) = (s.span(0.0), s.street());
    let b = bays(s);
    let cols: Vec<V2> = b.iter().flat_map(lights).collect();
    let deep = 0.23;
    if k.m.near() && k.lean < 2 {
        let holes: Vec<Hole> = cols.iter().flat_map(|c| rows.iter().map(|r| hole(*c, r[0], r[1]))).collect();
        k.panel(s, "Wall", u, z, 0.0, &holes);
        for h in &holes { sashes(k, s, h, deep) }
    } else { k.windows(s, &Grid { u, z, cols: &cols, rows, win: &Win { deep, bar: k.m.pick(0.07, 0.07, 0.0), ..WIN }, ..GRID }) }
    // one sill to a bay, and between the ribs a panel of patterned brick under each pair
    if k.m.mid() { for r in rows { for b in &b {
        let l = lights(b);
        let a = [l[0][0] - 0.07, l[l.len() - 1][1] + 0.07];
        if k.m.l == 1 { k.quad(s, "Stone", a, [r[0] - 0.16, r[0]], 0.03) } else { k.quad(s, "Stone", a, [r[0] - 0.13, r[0]], 0.07); if street { k.strip(s, "Stone", Some(a), 0.0, 0.07, r[0], true) } }
        if b.1 && r[0] - z[0] > 1.2 { k.quad(s, "Panel", a, [r[0] - FL + HEAD - SILL + 0.10, r[0] - 0.22], 0.012) }
    } } }
    if rich && street && k.m.mid() { let r = rows[rows.len() - 1]; for b in b.iter().filter(|b| !b.1) { let c = lights(b)[0]; let t = 0.20;
        for u in [[c[0] - t, c[0]], [c[1], c[1] + t]] { k.quad(s, "Stone", u, [r[0] - 0.16, r[1]], 0.04) }
        k.quad(s, "Stone", [c[0] - t, c[1] + t], [r[1], r[1] + 0.26], 0.04);
    } }
    // (from afar a low storey keeps those at its corners)
    let (all, n) = (ribs(s), ribs(s).len());
    for (i, p) in all.iter().enumerate() { if k.m.mid() || z[1] - z[0] > 8.0 || i == 0 || i + 1 == n { k.pier(s, "Rib", *p, [0.0, RIB_OUT], z, false) } }
}
/// The end of a tier at `z`: a line of stone, a parapet of brick `h` high with a stone coping, and the ribs through it with a
/// stone on each (`all` of them, or those at the corners).
fn top(k: &mut Kit, ring: &[V2], ss: &[Side], z: f64, h: f64, all: bool) {
    let y = k.ledge(ss, "Stone", z - 0.12, 0.0, &[[0.18, 0.06]]);
    k.roof(ring, z, h, "Wall", "Stone", "Roof", true);
    for s in ss {
        let n = ribs(s).len();
        for (i, p) in ribs(s).iter().enumerate() {
            if !(all && s.street()) && i > 0 && i + 1 < n { if k.m.mid() { k.pier(s, "Rib", *p, [0.0, RIB_OUT], [z - 0.12, z + h * 0.72], true) } continue }
            if k.m.l == 2 { k.quad(s, "Rib", *p, [z - 0.1, z + h + 0.45], RIB_OUT); continue }
            // (the one at a corner belongs to both walls)
            let last = i + 1 == n;
            let u = [if i == 0 { 0.36 } else { p[0] - 0.05 }, if last { s.u1(RIB_OUT + 0.05) } else { p[1] + 0.05 }];
            let u = if i == 0 { [u[0].min(p[1]), p[1] + 0.05] } else { u };
            k.bx(s, "Rib", u, [-0.36, RIB_OUT + 0.03], [y - 0.05, z + h + 0.40], "b");
            k.bx(s, "Stone", [u[0] - 0.05, u[1] + 0.05], [-0.41, RIB_OUT + 0.08], [z + h + 0.40, z + h + 0.58], if k.m.near() { "" } else { "b" });
        }
    }
}

// ------------------------------------------------------------------------------------------------------------ the tank house
/// The house on the roof `r` of the last floor of the block `q`. `high`: the roof over the street.
fn house(k: &mut Kit, r: [f64; 4], q: [f64; 4], high: f64, shape: u8, n: i32) {
    let z = k.z(n);
    let c = [(r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0];
    let along = q[2] - q[0] >= q[3] - q[1];
    // (a plan round `c`: half its length, half its width)
    let plan = |a: f64, b: f64| if along { [c[0] - a, c[1] - b, c[0] + a, c[1] + b] } else { [c[0] - b, c[1] - a, c[0] + b, c[1] + a] };
    let sort = |r: [f64; 4]| if along { [r[2] - r[0], r[3] - r[1]] } else { [r[3] - r[1], r[2] - r[0]] };
    let (all, roof) = (sort(q), sort(r));
    let slim = all[1] + 0.9;
    let narrow = slim < 14.0;
    // a low storey, set in from the last terrace; on a narrow lot as wide as the parapets leave
    let gap = if narrow { 0.55 } else { 1.05 };
    let low = [(all[0] * 0.67).min(roof[0] - 2.0 * gap), if narrow { roof[1] - 2.0 * gap } else { (all[1] * 0.67).min(roof[1] - 2.0 * gap) }];
    if low[0].min(low[1]) < 2.6 { return }
    // (there, with two shapes, what the house stands on is that storey: one step less, and a larger house)
    let one = narrow && shape != 3;
    let t = if one { 0.0 } else if n >= 14 { 3.1 } else { 2.7 };
    if !one {
        let ring = block(plan(low[0] / 2.0, low[1] / 2.0), 0.0);
        let ss = sides(&ring);
        for s in &ss { wall(k, s, [z, z + t], &[[z + 1.05, z + t - 0.55]], false) }
        top(k, &ring, &ss, z + t, 0.42, false);
    }
    // the house on it
    let z = z + t;
    let edge = if one { 0.0 } else if narrow { 0.45 } else { 0.95 };
    let room = [low[0] - 2.0 * edge, low[1] - 2.0 * edge];
    let wide = (if narrow { room[1] } else { slim * (0.47 + 0.08 * cl(all[0] / all[1] - 1.2, 0.0, 1.0)) }).min(high * 0.23).min(room[0].min(room[1]));
    if wide < 1.6 { return }
    let h = (wide * cl(1.12 + (11.0 - wide) * 0.05, 1.12, 1.45)).min(high * 0.17).min(16.0).max(3.6);
    // (what it stands on: as wide as it is, and on a long lot longer)
    let len = if one { room[0] } else { (all[0] * 0.43).min(room[0]) };
    let len = if len < wide + 1.6 { wide } else { len };
    match shape {
        1 => octagon(k, c, wide / 2.0, plan(len / 2.0, wide / 2.0), z, h),
        2 => arcade(k, about(c, wide / 2.0), plan(len / 2.0, wide / 2.0), z, h * 0.86),
        _ => long(k, plan((roof[0] * 0.38).min(wide * 1.9).min(room[0] / 2.0), wide * 0.42), z, h * 0.74),
    }
}
/// A long storey of brick with blind arches for a house to stand on, up to `z[1]`. Returns where its roof lies.
fn plinth(k: &mut Kit, r: [f64; 4], z: V2) -> f64 {
    let ring = block(r, 0.0);
    let ss = sides(&ring);
    for s in &ss { let m = (s.l / 2.3).round().max(1.0) as usize; arches(k, s, z, [(z[1] - z[0]) * 0.26, (z[1] - z[0]) * 0.17], m, 0.56, true) }
    let y = k.ledge(&ss, "Stone", z[1] - 0.05, 0.0, &[[0.16, 0.10], [0.20, 0.22]]);
    k.roof(&ring, y - 0.02, 0.30, "Wall", "Stone", "Roof", true);
    y
}
/// A wall of brick with tall louvred openings under round arches, `m` of them, stone rings over them.
fn louvres(k: &mut Kit, s: &Side, z: V2, foot: f64, head: f64, m: usize, share: f64) { arches(k, s, z, [foot, head], m, share, false) }
/// The same, or `blind`: shallow, with brick behind.
fn arches(k: &mut Kit, s: &Side, z: V2, [foot, head]: V2, m: usize, share: f64, blind: bool) {
    let back = if blind { "Panel" } else { "Louver" };
    let e = s.l * 0.06;
    let one = (s.l - 2.0 * e) / m as f64;
    let w = one * share / 2.0;
    let holes: Vec<Hole> = (0..m).map(|i| { let c = e + (i as f64 + 0.5) * one; Hole { u: [c - w, c + w], z: [z[0] + foot, z[1] - head], arch: w } }).collect();
    let (u, deep) = (s.span(0.0), if blind { 0.14 } else { cl(w * 0.5, 0.16, 0.40) });
    if holes[0].z[1] - holes[0].z[0] < w * 1.4 { k.quad(s, "Wall", u, z, 0.0); return }
    if k.m.l == 2 { k.quad(s, "Wall", u, z, 0.0); for h in &holes { k.quad(s, back, h.u, [h.z[0], h.z[1] - w * 0.40], 0.05); if w > 0.5 { k.quad(s, "Stone", h.u, [h.z[1] - w * 0.40, h.z[1] - w * 0.40 + 0.35], 0.05) } } return }
    k.panel(s, "Wall", u, z, 0.0, &holes);
    for h in &holes {
        k.cheeks(s, "Wall", h.u, [-deep, 0.0], h.z);
        k.strip(s, "Wall", Some(h.u), -deep, 0.0, h.z[1], false);
        k.strip(s, "Stone", Some([h.u[0] - 0.0, h.u[1]]), -deep, 0.0, h.z[0], true);
        k.quad(s, back, h.u, h.z, -deep);
        if k.m.near() && !blind {
            let n = ((h.z[1] - h.z[0]) / 0.42).round() as usize;
            for i in 1..n { let y = h.z[0] + (h.z[1] - h.z[0]) * i as f64 / n as f64; k.quad(s, "Slat", h.u, [y - 0.09, y + 0.07], -deep + 0.05) }
            k.bx(s, "Slat", [h.mid() - 0.05, h.mid() + 0.05], [-deep, -deep + 0.09], h.z, "kbt");
        }
        k.bx(s, "Stone", [h.u[0] - 0.12, h.u[1] + 0.12], [0.0, 0.12], [h.z[0] - 0.24, h.z[0]], "k");
        ring(k, s, h, cl(w * 0.34, 0.16, 0.34));
    }
}
/// The stones over a round arch.
fn ring(k: &mut Kit, s: &Side, h: &Hole, t: f64) {
    let (n, r, c) = (k.m.pick(10, 5, 4), h.w() / 2.0, [h.mid(), h.z[1] - h.w() / 2.0]);
    let p = |i: usize, r: f64| { let a = std::f64::consts::PI * (1.0 - i as f64 / n as f64); s.at(c[0] + a.cos() * r, 0.04, c[1] + a.sin() * r) };
    for i in 0..n { k.m.quad("Stone", p(i, r), p(i + 1, r), p(i + 1, r + t), p(i, r + t)) }
    if k.m.near() { k.bx(s, "Stone", [c[0] - 0.13, c[0] + 0.13], [0.0, 0.12], [h.z[1] - 0.04, h.z[1] + t + 0.12], "kb") }
}
/// A stepped buttress: `s` stands at its middle and looks away from the house; half its width, how far out it stands below and
/// above, from where up to where, and where it steps.
fn buttress(k: &mut Kit, s: &Side, e: f64, out: V2, z: V2, step: f64) {
    if k.m.l == 2 {
        // (from afar one box, as deep as its longer part, under its pointed stone)
        let w = if step - z[0] > (z[1] - z[0]) * 0.6 { out[0] } else { (out[0] + out[1]) / 2.0 };
        k.bx(s, "Rib", [-e, e], [-e, w], z, "kbt");
        let (a, b) = ([[-e, w], [e, w], [e, -e], [-e, -e]], (w - e) / 2.0);
        for i in 0..4 { let (p, r) = (a[i], a[(i + 1) % 4]); k.m.poly("Stone", &[s.at(p[0], p[1], z[1]), s.at(r[0], r[1], z[1]), s.at(0.0, b, z[1] + 0.20 + e * 1.3)]) }
        return;
    }
    k.bx(s, "Rib", [-e, e], [-e, out[0]], [z[0], step], "kbt");
    let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
    let t = step + (out[0] - out[1]) * 1.5;
    k.m.quad("Stone", q(-e, out[0], step), q(e, out[0], step), q(e, out[1], t), q(-e, out[1], t));
    k.m.poly("Stone", &[q(e, out[0], step), q(e, out[1], step), q(e, out[1], t)]);
    k.m.poly("Stone", &[q(-e, out[1], step), q(-e, out[0], step), q(-e, out[1], t)]);
    k.bx(s, "Rib", [-e, e], [-e, out[1]], [step, z[1]], "bt");
    let g = k.m.pick(0.07, 0.06, 0.0);
    k.bx(s, "Stone", [-e - g, e + g], [-e - g, out[1] + g], [z[1], z[1] + 0.20], if k.m.near() { "" } else { "b" });
    // its top slopes to all sides
    let (a, b) = ([[-e, out[1]], [e, out[1]], [e, -e], [-e, -e]], (out[1] - e) / 2.0);
    let (y, tip) = (z[1] + 0.20, z[1] + 0.20 + e * 1.3);
    for i in 0..4 { let (p, r) = (a[i], a[(i + 1) % 4]); k.m.poly("Stone", &[q(p[0], p[1], y), q(r[0], r[1], y), q(0.0, b, tip)]) }
}
/// Which way a corner of a house looks.
fn corner(p: V2, c: V2) -> Side { let v = [p[0] - c[0], p[1] - c[1]]; let l = v[0].hypot(v[1]); let o = [v[0] / l, v[1] / l]; Side { a: p, d: [-o[1], o[0]], o, l: 1.0, e: [0.0; 2] } }
/// One of the four great buttresses of the eight-sided house: a slab `2 e` wide that looks away from `c`, stands `w` metres
/// from there up to `z`, below and above, and ends in a flat stone. `foot`: where it starts, and how near to `c`.
fn great(k: &mut Kit, c: V2, o: V2, e: f64, foot: V2, w: V2, z: V2) {
    let s = &Side { a: c, d: [-o[1], o[0]], o, l: 1.0, e: [0.0; 2] };
    let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
    let mut y = foot[0];
    for (w, t) in w.into_iter().zip(z) { k.bx(s, "Rib", [-e, e], [foot[1], w], [y, t], "kbt"); y = t }
    // (a slope of stone up to the upper, thinner part)
    let (t, t2) = (z[0], z[0] + (w[0] - w[1]) * 1.1);
    k.m.quad("Stone", q(-e, w[0], t), q(e, w[0], t), q(e, w[1], t2), q(-e, w[1], t2));
    for (u, a, b) in [(e, w[0], w[1]), (-e, w[1], w[0])] { k.m.poly("Rib", &[q(u, a, t), q(u, b, t), q(u, w[1], t2)]) }
    let g = k.m.pick(0.09, 0.09, 0.0);
    k.bx(s, "Stone", [-e - g, e + g], [foot[1], w[1] + g], [z[1], z[1] + 0.32], if k.m.near() { "k" } else { "kb" });
}
/// 1: a square storey with cut corners (on a long lot a long one, `r`), and on it eight sides between four great buttresses, under
/// a low cap of copper.
fn octagon(k: &mut Kit, c: V2, b: f64, r: [f64; 4], z: f64, h: f64) {
    let (h1, h2) = (h * 0.27, h * 0.55);
    let square = (r[2] - r[0] - r[3] + r[1]).abs() < 0.1;
    let y = if square {
        let base = cuts(r, b * 0.24);
        let ss = sides(&base);
        for s in &ss {
            if s.l < b { k.quad(s, "Wall", s.span(0.0), [z, z + h1], 0.0); continue }
            let m = (s.l / 1.9).round().clamp(2.0, 7.0) as usize;
            louvres(k, s, [z, z + h1], h1 * 0.30, h1 * 0.22, m, 0.42);
        }
        let y = k.ledge(&ss, "Stone", z + h1 - 0.05, 0.0, &[[0.16, 0.10], [0.20, 0.22]]);
        k.m.poly("Roof", &base.iter().map(|p| at(*p, y - 0.02)).collect::<Vec<_>>());
        y
    } else { plinth(k, r, [z, z + h1.max(2.6)]) };
    // the eight sides
    let a = b * 0.86;
    let ring = eight(c, a);
    let ss = sides(&ring);
    let t = y + h2;
    for s in &ss { if s.cut() { k.quad(s, "Wall", s.span(0.0), [y - 0.02, t], 0.0) } else { louvres(k, s, [y - 0.02, t], h2 * 0.16, h2 * 0.17, 1, 0.54) } }
    let d = std::f64::consts::FRAC_1_SQRT_2;
    for o in [[-d, -d], [d, -d], [d, d], [-d, d]] { great(k, c, o, b * 0.15, [if square { z } else { y - 0.02 }, a - 0.10], [b * 1.31, b * 1.07], [y + h2 * 0.34, y + h2 * 0.84]) }
    // (a line of stone where the arches spring, and one under the parapet)
    let v = k.ledge(&ss, "Stone", t - 0.05, 0.0, &[[0.18, 0.10], [0.20, 0.24], [0.12, 0.32]]);
    let p = cl(h * 0.075, 0.45, 1.1);
    k.roof(&ring, v - 0.02, p, "Wall", "Stone", "Roof", true);
    if k.m.mid() { for s in &ss { let n = (s.l / 0.95).round().max(2.0); let at: Vec<f64> = (0..n as usize).map(|i| (i as f64 + 0.5) * s.l / n).collect(); k.row(s, "Stone", &at, 0.0, t - 0.42, [0.24, 0.36, 0.18]) } }
    // the cap
    let r = a - 0.62;
    if r < 0.4 { return }
    let rise = h * 0.20;
    let (o, i) = (eight(c, r), eight(c, r * 0.30));
    let w = v + p * 0.45;
    k.m.prism("Copper", &o, v - 0.02, w, None, None);
    k.m.loft("Copper", &o, &i, w, w + rise);
    if k.m.mid() { for j in 0..8 { k.beam(at(o[j], w), at(i[j], w + rise), cl(a * 0.035, 0.10, 0.20), "Seam") } }
    let d = w + rise;
    k.m.prism("Copper", &eight(c, r * 0.30 + 0.05), d - 0.03, d + b * 0.13, None, None);
    k.m.loft("Copper", &eight(c, r * 0.36 + 0.05), &eight(c, 0.09), d + b * 0.13, d + b * 0.13 + r * 0.24);
    k.m.poly("Copper", &eight(c, r * 0.36 + 0.05).iter().rev().map(|p| at(*p, d + b * 0.13)).collect::<Vec<_>>());
}
/// 2: a square house `r`: a plinth `p` with a stone on each corner, an open arcade with louvres behind it, broad eaves on brackets, tiles.
fn arcade(k: &mut Kit, r: [f64; 4], p: [f64; 4], z: f64, h: f64) {
    let w = r[2] - r[0];
    let c = [(r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0];
    let square = (p[2] - p[0] - p[3] + p[1]).abs() < 0.1;
    let h0 = if square { h * 0.20 } else { (h * 0.28).max(2.6) };
    let y = if square {
        let low = sides(&block(r, 0.0));
        for s in &low { k.quad(s, "Wall", s.span(0.0), [z, z + h0], 0.0) }
        let y = k.ledge(&low, "Stone", z + h0 - 0.05, 0.0, &[[0.18, 0.08], [0.18, 0.18]]);
        k.m.poly("Roof", &block(r, 0.0).iter().map(|p| at(*p, y - 0.02)).collect::<Vec<_>>());
        y
    } else { plinth(k, p, [z, z + h0]) };
    let e = cl(w * 0.05, 0.20, 0.55);
    let q = grow(r, -w * 0.075);
    let ring = block(q, 0.0);
    let ss = sides(&ring);
    let t = z + h0 + h * 0.58;
    let m = (w / 2.5).round().clamp(2.0, 6.0) as usize;
    for s in &ss {
        // (piers at the corners, the arches between them)
        let end = w * 0.085;
        let mid = Side { e: [0.0; 2], ..s.part(end, s.l - end) };
        louvres(k, &mid, [y - 0.02, t], (t - y) * 0.10, (t - y) * 0.16, m, 0.70);
        for u in [[s.u0(0.12), end], [s.l - end, s.u1(0.12)]] { k.pier(s, "Rib", u, [0.0, 0.12], [y - 0.02, t], false); k.quad(s, "Wall", [u[0].max(0.0), u[1].min(s.l)], [y - 0.02, t], 0.0) }
        // slim posts of stone between the arches
        if k.m.mid() && m > 1 { let x = 0.06 * mid.l; let one = (mid.l - 2.0 * x) / m as f64; let spring = t - (t - y) * 0.16 - one * 0.35; for i in 1..m { let u = x + one * i as f64; k.bx(&mid, "Stone", [u - one * 0.09, u + one * 0.09], [0.0, 0.10], [y + (t - y) * 0.10, spring], "kb"); k.bx(&mid, "Stone", [u - one * 0.15, u + one * 0.15], [0.0, 0.16], [spring - 0.22, spring], "k") } }
    }
    // stones on the corners of the plinth
    if square { for p in block(r, 0.0) { let s = corner(p, c); let s = Side { a: s.p(0.0, -e * 1.5), ..s }; buttress(k, &s, e, [e, e], [z, y + h * 0.07], z + h0 * 0.5) } }
    let v = k.ledge(&ss, "Stone", t - 0.05, 0.0, &[[0.20, 0.14], [0.22, 0.26]]);
    let over = cl(w * 0.06, 0.40, 0.95);
    if k.m.mid() { for s in &ss { let n = (s.l / 1.0).round().max(2.0); let at: Vec<f64> = (0..n as usize).map(|i| (i as f64 + 0.5) * s.l / n).collect(); k.row(s, "Stone", &at, 0.0, v, [0.20, 0.26, over * 0.75]) } }
    // the low roof, its eaves closed below
    let (o, y) = (grow(q, over), v + 0.26);
    for s in &sides(&block(q, 0.0)) { k.quad(s, "Wall", s.span(0.0), [v - 0.02, y], 0.0) }
    for s in &sides(&block(o, 0.0)) { k.quad(s, "TileRib", s.span(0.0), [y, y + 0.20], 0.0); k.strip(s, "TileRib", None, -over - 0.1, 0.0, y, false) }
    let (run, rise) = (w * 0.36, h * 0.24);
    let l = k.hip(o, y + 0.20, 0.0, run, rise, "Tile", "TileRib", 0.62);
    if k.m.mid() { let (a, b) = (block(o, 0.0), block(l, 0.0)); for i in 0..4 { k.beam(at(a[i], y + 0.20), at(b[i], y + 0.20 + rise), cl(w * 0.018, 0.12, 0.24), "TileRib") } }
    // a small louvred turret on the ridge
    let y = y + 0.20 + rise;
    let (b, g) = (block(l, 0.0), h * 0.12);
    k.m.poly("TileRib", &b.iter().map(|p| at(*p, y)).collect::<Vec<_>>());
    let i = grow(l, -(l[2] - l[0]) * 0.16);
    k.m.bx("Louver", i[0], i[1], y, i[2], i[3], y + g, "tb");
    if k.m.mid() { let e = (i[2] - i[0]) * 0.10; for p in block(grow(i, -e * 0.4), 0.0) { k.m.bx("TileRib", p[0] - e, p[1] - e, y, p[0] + e, p[1] + e, y + g, "tb") } }
    let f = grow(i, (i[2] - i[0]) * 0.18);
    k.m.poly("TileRib", &block(f, 0.0).iter().rev().map(|p| at(*p, y + g)).collect::<Vec<_>>());
    k.m.loft("Tile", &block(f, 0.0), &block(about(c, 0.10), 0.0), y + g, y + g + (f[2] - f[0]) * 0.34);
}
/// 3: a long low house: blind arches between ribs, a taller middle with a stepped parapet, and a pylon at each end.
fn long(k: &mut Kit, r: [f64; 4], z: f64, h: f64) {
    let ring = block(r, 0.0);
    let ss = sides(&ring);
    let along_x = r[2] - r[0] >= r[3] - r[1];
    let short = (r[2] - r[0]).min(r[3] - r[1]);
    let len = (r[2] - r[0]).max(r[3] - r[1]);
    let t = z + h * 0.72;
    for s in &ss {
        let m = (s.l / 2.7).round().max(1.0) as usize;
        louvres(k, s, [z, t], h * 0.12, h * 0.13, m, 0.50);
        let (e, one) = (s.l * 0.06, s.l * 0.88 / m as f64);
        if k.m.mid() { for i in 1..m { let u = e + one * i as f64; buttress(k, &Side { a: s.p(u, 0.0), ..*s }, cl(one * 0.09, 0.14, 0.26), [0.42, 0.20], [z, t + 0.55], z + h * 0.30) } }
    }
    let v = k.ledge(&ss, "Stone", t - 0.05, 0.0, &[[0.18, 0.08], [0.18, 0.18]]);
    k.roof(&ring, v - 0.02, 0.60, "Wall", "Stone", "Roof", true);
    // the middle stands up over the rest
    let by = |r: [f64; 4], a: f64, b: f64| if along_x { [r[0] + a, r[1] + b, r[2] - a, r[3] - b] } else { [r[0] + b, r[1] + a, r[2] - b, r[3] - a] };
    let mid = by(r, len * 0.27, short * 0.09);
    let block2 = block(mid, 0.0);
    let ms = sides(&block2);
    let y = z + h * 1.02;
    for s in &ms {
        k.quad(s, "Wall", s.span(0.0), [v - 0.02, y], 0.0);
        let m = (s.l / 1.6).round().max(1.0) as usize;
        for i in 0..m { let c = s.l * (i as f64 + 0.5) / m as f64; let w = s.l / m as f64 * 0.22; if k.m.mid() || w > 0.3 { k.quad(s, "Louver", [c - w, c + w], [v + 0.62 + h * 0.03, y - h * 0.05], 0.03) } }
    }
    let y = k.ledge(&ms, "Stone", y - 0.05, 0.0, &[[0.16, 0.10], [0.18, 0.22]]);
    k.roof(&block2, y - 0.02, 0.45, "Wall", "Stone", "Roof", true);
    // (each parapet rises one plain step in its middle)
    for s in &ms {
        let (u, q) = ([s.l * 0.24, s.l * 0.76], [y + 0.40, y + 0.40 + cl(h * 0.09, 0.45, 1.0)]);
        k.bx(s, "Wall", u, [-0.30, 0.05], q, "b");
        k.bx(s, "Stone", [u[0] - 0.08, u[1] + 0.08], [-0.38, 0.13], [q[1], q[1] + 0.16], if k.m.near() { "" } else { "b" });
    }
    // the pylons at its four corners
    let e = cl(short * 0.085, 0.24, 0.62);
    let c = [(r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0];
    for p in ring { let o = Side { a: p, d: [1.0, 0.0], o: [0.0, -1.0], l: 1.0, e: [0.0; 2] }; let s = Side { a: [p[0] + if p[0] > c[0] { -e * 0.6 } else { e * 0.6 }, p[1] + if p[1] > c[1] { -e * 0.6 } else { e * 0.6 }], ..o }; buttress(k, &s, e, [e, e], [z, z + h * 0.94], z + h * 0.4) }
}

// ------------------------------------------------------------------------------------------------------------ the street
/// Even bays of a street front, `about` metres each; an odd number on the main one, whose middle is the entrance.
fn even(s: &Side, about: f64) -> Vec<V2> {
    let x = (s.l - 1.4) / about;
    let n = if s.main() { 2 * ((x - 1.0) / 2.0).round().max(0.0) as usize + 1 } else { round_even(x).max(1.0) as usize };
    let one = (s.l - 1.4) / n as f64;
    (0..n).map(|i| [0.7 + one * i as f64, 0.7 + one * (i + 1) as f64]).collect()
}
/// The limestone floors. 1: a lobby behind tall windows; 2: shops under awnings; 3: front doors of their own behind an iron rail.
fn foot(k: &mut Kit, ss: &[Side], ground: u8, base: i32) {
    let top = k.z(base) - 0.36;
    let low = GH.min(top);
    if base > 1 { k.ledge(ss, "Stone", low - 0.06, OUT, &[[0.12, 0.06], [0.14, 0.15]]); }
    for s in ss {
        let u = s.span(OUT);
        let cols: Vec<V2> = bays(s).iter().flat_map(lights).collect();
        if !s.street() {
            let rows = [vec![[1.2, 3.4]], k.rows(1, base, SILL, HEAD)].concat();
            k.windows(s, &Grid { mat: "Base", u, z: [0.0, top], w: OUT, cols: &cols, rows: &rows, win: &Win { deep: 0.27, ..WIN }, ..GRID });
            continue;
        }
        street(k, s, ground, low);
        if base < 2 { continue }
        let win = Win { panes: Panes::Sash(3, 2), deep: 0.28, bar: 0.07, sill: "Stone", ..WIN };
        k.windows(s, &Grid { mat: "Base", u, z: [low + if k.m.l == 2 { 0.14 } else { 0.20 }, top], w: OUT, cols: &cols, rows: &k.rows(1, base, SILL, HEAD), win: &win, ..GRID });
        // flat stones over the windows, a carved panel between the floors under each pair
        if k.m.mid() { for f in 1..base { let y = k.z(f); for b in bays(s) { let l = lights(&b); let a = [l[0][0] - 0.14, l[l.len() - 1][1] + 0.14];
            k.bx(s, "Stone", a, [OUT, OUT + 0.10], [y + HEAD, y + HEAD + 0.24], "k");
            if b.1 && f > 1 { let z = [y - FL + HEAD + 0.42, y + SILL - 0.22]; k.quad(s, "Stone", a, z, OUT + 0.03); if k.m.near() { let n = 4; let one = (a[1] - a[0] - 0.2) / n as f64; for i in 0..n { let x = a[0] + 0.1 + one * i as f64; k.quad(s, "Carve", [x + 0.08, x + one - 0.08], [z[0] + 0.12, z[1] - 0.12], OUT + 0.036) } } }
        } } }
    }
}
fn street(k: &mut Kit, s: &Side, ground: u8, low: f64) {
    let shift = -s.u0(OUT);
    let own = ground == 3;
    let b: Vec<V2> = even(s, if ground == 2 { 4.7 } else { 3.9 }).iter().map(|b| [b[0] + shift, b[1] + shift]).collect();
    let s = &s.out(OUT);
    let mid = if s.main() { b.len() / 2 } else { usize::MAX };
    let c = |b: &V2| (b[0] + b[1]) / 2.0;
    let half = |b: &V2, by: f64, most: f64| ((b[1] - b[0]) / 2.0 - by).clamp(0.45, most);
    let door = Entry { wide: 2.6, head: 1.0, frame: "Iron", stone: "Stone", cover: Cover::Cloth("Canopy"), lamps: true, ..ENTRY };
    // (a door of their own to every third bay)
    let private = |i: usize| own && i != mid && i % 3 == 1;
    let holes: Vec<Hole> = b.iter().enumerate().map(|(i, b)| {
        if i == mid { let e = door.wide.min(b[1] - b[0] - 0.9) / 2.0; return hole([c(b) - e, c(b) + e], 0.0, low - door.head) }
        if ground == 2 { let h = half(b, 0.38, 9.0); return hole([c(b) - h, c(b) + h], 0.0, low - 0.62) }
        if private(i) { return hole([c(b) - 0.62, c(b) + 0.62], 0.0, 3.05) }
        let h = half(b, 0.62, if own { 0.95 } else { 1.15 });
        hole([c(b) - h, c(b) + h], if own { 1.05 } else { 0.85 }, low - 1.0)
    }).collect();
    k.panel(s, "Base", s.span(0.0), [0.0, low], 0.0, &holes);
    let mut free: Vec<V2> = vec![];
    for (i, h) in holes.iter().enumerate() {
        if i == mid {
            free.push([h.u[0] - 0.45, h.u[1] + 0.45]);
            k.entrance(s, h, 0.0, "Stone", &door);
            if !k.m.near() { k.cheeks(s, "Stone", h.u, [-0.3, 0.0], [0.0, h.z[1]]) }
        } else if ground == 2 {
            free.push(h.u);
            k.shop(s, h, 0.0, "Base", &Shop { frame: "Iron", foot: "Foot", awning: "Awning", pane: 1.5, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 }));
        } else if private(i) {
            // a panelled door under a stone hood, up one step
            free.push([h.u[0] - 0.3, h.u[1] + 0.3]);
            k.cheeks(s, "Stone", h.u, [-0.35, 0.0], h.z);
            k.strip(s, "Stone", Some(h.u), -0.35, 0.0, h.z[1], false);
            if k.m.mid() { k.quad(s, "Iron", h.u, h.z, -0.35); k.door(s, h.u, 0.0, 2.35, -0.28, "Iron", "Lobby", 1); k.pane(s, "Lobby", [h.u[0] + 0.1, h.u[1] - 0.1], [2.45, 2.95], -0.33, 0.0) } else { k.quad(s, "Lobby", h.u, h.z, -0.3) }
            for u in [[h.u[0] - 0.28, h.u[0]], [h.u[1], h.u[1] + 0.28]] { k.pier(s, "Stone", u, [0.0, 0.12], [0.0, 3.05], false) }
            k.bx(s, "Stone", [h.u[0] - 0.34, h.u[1] + 0.34], [0.0, 0.18], [3.05, 3.35], "k");
            k.bx(s, "Stone", [h.u[0] - 0.44, h.u[1] + 0.44], [0.0, 0.42], [3.35, 3.52], "k");
            k.bx(s, "Stone", [h.u[0] - 0.3, h.u[1] + 0.3], [0.0, 0.45], [0.0, 0.16], "kb");
        } else {
            let win = Win { panes: if own { Panes::Sash(3, 2) } else { Panes::Tee(2) }, frame: if own { "Frame" } else { "Iron" }, glass: if own { "Glass" } else { "Lobby" }, deep: 0.32, bar: 0.085, sill: "Stone", over: Over::Key("Stone", 0.32), ..WIN };
            k.win(s, h, 0.0, "Base", &win);
        }
    }
    // the dark foot of the wall
    if k.m.mid() { let mut x = s.u0(0.06); free.push([s.u1(0.06); 2]); for h in &free { if h[0] - x > 0.08 { k.bx(s, "Foot", [x, h[0]], [0.0, 0.06], [0.0, 0.60], "kb") } x = h[1] } }
    // the rail along the pavement, open at the doors
    if own && k.m.near() { let mut x = 0.2; for h in free.iter() { let to = (h[0] - 0.15).min(s.l - 0.2); if to - x > 0.8 { let p = [s.at(x, 0.15, 0.0), s.at(x, 0.85, 0.0), s.at(to, 0.85, 0.0), s.at(to, 0.15, 0.0)]; k.rail(&p, 1.0, "Iron") } x = h[1] + 0.15 } }
}
