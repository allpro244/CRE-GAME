//! STEEPLE HOTEL, after the Sherry-Netherland, Fifth Avenue, New York, 1927: a slim brick tower on a base of cut limestone with
//! an iron marquee, single windows evenly spaced, the two bays beside each corner between shallow ribs, stone balconies at a few
//! floors, and a top that steps in twice under a steep roof. Shapes: an eight-sided steeple on a stage with buttresses and tall
//! arches; a steep square roof behind a stone parapet; a tall mansard under a small lantern. On a broad lot the wings stop at
//! plain terraces and one more step, so that the tower in the middle has the only pitched roof.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.6;
const FL: f64 = 3.3;
const SILL: f64 = 0.58;
const HEAD: f64 = 2.76;
/// from window to window, and how wide one is
const PITCH: f64 = 2.95;
const WIDE: f64 = 1.28;
/// how far the limestone stands out in front of the brick
const OUT: f64 = 0.14;

/// A rectangle with all four corners cut, `c` along each side.
fn oct(r: [f64; 4], c: f64) -> Vec<V2> { if c < 0.05 { block(r, 0.0) } else { cuts(r, c) } }
fn cuts(r: [f64; 4], c: f64) -> Vec<V2> { let [x0, y0, x1, y1] = r; vec![[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]] }
/// Eight even sides, `r` metres from the middle.
fn eight(r: f64) -> Vec<V2> { cuts([-r, -r, r, r], r * 0.5858) }
fn short(s: &Side) -> bool { s.l < 2.7 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.52, lot.d / 2.0 - 0.52, lot.floors as i32);
    let (slim, half) = (lot.w.min(lot.d), hw.min(hd));
    let base = if n >= 22 { 4 } else if n >= 10 { 3 } else if n >= 5 { 2 } else { 1 };
    k.foot(base);
    let over = n - base;
    let part = |x: f64, lo: i32, hi: i32| ((n as f64 * x).round() as i32).clamp(lo, hi);
    let q = [-hw, -hd, hw, hd];
    let cut = if lot.shape == 2 { 0.0 } else { cl(slim * 0.062, 0.55, 1.75) };
    // the floors of the two steps, how far the first stands back, and how wide the last one is
    let high = if lot.raised { f64::MAX } else { k.z(n) };
    // (`a`: half the width of the last stage; of the mansard, half its length)
    let (long, broad) = (hw.max(hd), hw.max(hd) > half * 1.5);
    let (mut t2, mut t3, set, a) = match lot.shape {
        1 => { let a = (slim * (0.335 + cl(14.0 - slim, 0.0, 4.0) * 0.007)).min(high * if broad { 0.125 } else { 0.105 }).max(half * 0.47).min(half - 0.75); (part(0.13, 1, 7), part(0.125, 2, 6), (half - a) * 0.46, a) }
        2 => { let a = (slim * 0.36).min(high * if broad { 0.14 } else { 0.125 }).max(half * 0.5).min(half - 0.7); (part(0.10, 1, 5), part(0.13, 2, 7), (half - a) * 0.5, a) }
        _ => (part(0.16, 1, 8), if n >= 38 && half > 17.0 { 4 } else if n >= 20 && !broad { 3 } else { 2 }, cl(slim * 0.075, 0.7, 4.0), if broad { (long * 0.6).min(half * 2.4) } else { long }),
    };
    if lot.under { (t2, t3) = (0, 0) }
    if over < 4 { t2 = 0 }
    if slim < 8.0 && lot.shape != 3 { t2 = 0 }
    // on a broad lot the wings stop under one more step, so that all of it climbs to the middle
    let wings = t2 > 0 && over > t3 + t2 + 2 && long - a > if lot.shape == 3 { 2.5 } else { 6.5 } && half > 4.5 && (t2 > 2 || long > half * 1.25);
    if wings { t2 = (t2 + 1).max(2) }
    t3 = t3.min(over - t2 - 1).max(0);
    let main = n - t2 - t3;

    // (stone gables and pointed corners are for a tower: a low house or one with wings has a plain parapet)
    let ornate = !wings && n >= 20;

    // the block
    let ring = oct(q, cut);
    let ss = sides(&ring);
    foot(&mut k, &ss, lot.ground, base);
    let z = k.ledge(&ss, "Stone", k.z(base) - 0.42, 0.0, &[[0.16, OUT + 0.06], [0.18, OUT + 0.18], [0.14, OUT + 0.30]]);
    shaft(&mut k, &ss, z, base..main);
    k.area(&ring, main);
    if lot.under { let z = k.z(main); cornice(&mut k, &ss, z, 1.0); k.roof(&ring, z, 0.9, "Wall", "Stone", "Roof", false); return k.info }
    terrace(&mut k, &ring, &ss, main, cl(slim * 0.13, 1.5, 3.6), t2 + t3 > 1, ornate || (lot.shape != 1 && !wings));
    // the steps
    let (mut r, mut c, mut f) = (q, cut, main);
    let step = |k: &mut Kit, r: [f64; 4], c: f64, f: Range<i32>, last: bool, gables: bool| {
        let ring = oct(r, c);
        let ss = sides(&ring);
        let z = k.z(f.start);
        for s in &ss { brick(k, s, z, f.clone(), false) }
        k.area(&ring, f.end - f.start);
        if last { terrace(k, &ring, &ss, f.end, cl(slim * 0.11, 1.3, 3.2), true, gables); }
    };
    // (a plan `x` along the long side of the lot and `y` along the short one, from the middle)
    let plan = |x: f64, y: f64| { let (x, y) = if hw > hd { (x, y) } else { (y, x) }; [-x, -y, x, y] };
    let inner = |set: f64| if lot.shape == 2 { 0.0 } else { cut + set * 0.55 };
    if wings {
        let (in1, in2) = if lot.shape == 3 { (0.9f64, 1.8) } else { ((half - a) * 0.32, (half - a) * 0.64) };
        let (l1, l2) = if lot.shape == 3 { (long - in1 - (long - a) * 0.12, a) } else { (long - in1 - (long - a) * 0.12, a + (long - a) * 0.42) };
        let f1 = f + t2 / 2;
        step(&mut k, plan(l1, half - in1), inner(in1), f..f1, true, false);
        (r, c) = (plan(l2, half - in2), inner(in2));
        step(&mut k, r, c, f1..f + t2, lot.shape != 3, false);
        f += t2;
    } else if t2 > 0 {
        (r, c) = (grow(q, -set), inner(set));
        step(&mut k, r, c, f..f + t2, lot.shape != 3, ornate && lot.shape == 1);
        f += t2;
    }
    match lot.shape {
        1 => crown8(&mut k, a, f..n),
        2 => {
            // (on a long lot the tower is a little longer than wide, never a slab)
            let own = |h: f64| if h <= half + 0.01 { a } else { (h - (half - a)).min(a * 1.18) };
            crown4(&mut k, [-own(hw), -own(hd), own(hw), own(hd)], f..n)
        }
        _ => mansard(&mut k, r, c, f..n, if broad { ["Grey", "GreyRib"] } else { ["Slate", "Rib"] }),
    }
    k.info.eaves = k.z(n);
    k.info
}

// ------------------------------------------------------------------------------------------------------------ walls
/// The windows of a wall: single ones, evenly.
fn singles(s: &Side) -> Vec<V2> { spread(s.l, if s.l > 8.0 { 0.55 } else { 0.25 }, if s.street() { PITCH } else { PITCH * 1.18 }, WIDE.min(s.l * 0.42)) }
/// Which windows have a balcony at the floors that have some: the second from each end and the middle.
fn marked(n: usize) -> Vec<usize> { match n { 0..=2 => vec![], 3 | 4 => (1..n - 1).collect(), 5 => vec![1, 3], _ => { let mut v = vec![1, n - 2]; if n > 8 { v.push(n / 2); if n % 2 == 0 { v.push(n / 2 - 1) } } v } } }

/// The brick of the block, parted by a belt of stone every nine floors or so, with balconies over each.
fn shaft(k: &mut Kit, ss: &[Side], z: f64, f: Range<i32>) {
    let mut z = z;
    let n = f.end - f.start;
    if n <= 0 { return }
    let parts = (n as f64 / 9.0).round().max(1.0) as i32;
    if k.m.l == 2 {
        // (one wall, with the belts and their balconies in front of it)
        for s in ss { brick(k, s, z, f.clone(), n > 6) }
        for i in 1..parts {
            let g = f.start + n * i / parts;
            for s in ss { k.quad(s, "Stone", s.span(0.18), [k.z(g) + 0.10, k.z(g) + 0.30], 0.18) }
            for s in ss.iter().filter(|s| s.street() && !short(s)) { let cols = singles(s); if cols.len() > 2 { for i in marked(cols.len()) { balcony(k, s, [cols[i][0] - 0.42, cols[i][1] + 0.42], k.z(g) + 0.30) } } }
        }
        return
    }
    for i in 0..parts {
        let g = f.start + n * i / parts..f.start + n * (i + 1) / parts;
        for s in ss { brick(k, s, z, g.clone(), i > 0 || n > 6) }
        if i + 1 < parts { z = k.ledge(ss, "Stone", k.z(g.end) - 0.02, 0.0, &[[0.16, 0.08], [0.16, 0.18]]) }
    }
}
/// Some floors of brick with single sash windows. `rich`: balconies at its first floor, carved panels under its last windows.
fn brick(k: &mut Kit, s: &Side, z0: f64, f: Range<i32>, rich: bool) {
    let (u, z) = (s.span(0.0), [z0, k.z(f.end)]);
    if f.is_empty() { return }
    if short(s) {
        // a cut corner: brick between stone edges
        k.quad(s, if k.m.l == 2 { "WallF" } else { "Wall" }, u, z, 0.0);
        return;
    }
    let street = s.street();
    let cols = singles(s);
    let rows = k.rows(f.start, f.end, SILL, HEAD);
    let win = Win { deep: 0.24, bar: k.m.pick(0.075, 0.075, 0.0), ..WIN };
    // the two bays beside each corner stand between shallow ribs, with darker brick from window to window: the ends of a front
    let e = if s.l < 9.0 || f.end - f.start < 2 { 0 } else if cols.len() >= 14 { 3 } else if cols.len() >= 7 { 2 } else if cols.len() >= 4 { 1 } else { 0 };
    let all = Grid { u, z, cols: &cols, rows: &rows, win: &win, ..GRID };
    if e == 0 || !k.m.near() { k.windows(s, &all) }
    else {
        let n = cols.len();
        let (a, b) = ((cols[e - 1][1] + cols[e][0]) / 2.0, (cols[n - e - 1][1] + cols[n - e][0]) / 2.0);
        for (u, c, apron) in [([u[0], a], 0..e, "Panel"), ([a, b], e..n - e, ""), ([b, u[1]], n - e..n, "Panel")] { k.windows(s, &Grid { u, cols: &cols[c], apron, ..all }) }
    }
    if e > 0 && k.m.mid() {
        let n = cols.len();
        for i in (0..e).chain(n - e - 1..n - 1) {
            let (c, w) = ((cols[i][1] + cols[i + 1][0]) / 2.0, if i + 1 == e || i + 1 == n - e { 0.29 } else { 0.21 });
            k.pier(s, "Wall", [c - w, c + w], [0.0, 0.13], z, true);
        }
        if k.m.l == 1 && street { for i in (0..e).chain(n - e..n) { for r in rows.windows(2) { k.quad(s, "Panel", cols[i], [r[0][1], r[1][0]], 0.012) } } }
    }
    if street { k.heads(s, "Stone", &cols, &rows, 0.10, 0.17) }
    sills(k, s, &cols, &rows);
    if k.m.mid() { edges(k, s, z) }
    if !rich || !street || cols.len() < 3 { return }
    let marks = marked(cols.len());
    let y = k.z(f.start);
    for (i, c) in cols.iter().enumerate() {
        if marks.contains(&i) { balcony(k, s, [c[0] - 0.42, c[1] + 0.42], y + 0.30) }
        if f.end - f.start > 3 && k.m.mid() {
            let last = rows[rows.len() - 1][0];
            panel(k, s, [c[0] - 0.02, c[1] + 0.02], [last - FL + (HEAD - SILL) + 0.28, last - 0.18]);
        }
    }
    // the windows at the balconies stand in stone
    if k.m.mid() { for i in marks { let c = cols[i]; surround(k, s, c, rows[0]) } }
}
/// Stones up both edges of a wall, long and short in turn: larger ones where two walls meet squarely.
fn edges(k: &mut Kit, s: &Side, z: V2) {
    if s.l < 3.4 { return }
    let square = s.e[0] > 0.5;
    let h = if square { k.m.pick(0.88, 1.76, 1.0) } else { k.m.pick(0.82, 1.64, 1.0) };
    for i in 0..((z[1] - z[0]) / h).floor() as i32 {
        let (w, y) = (if square { if i % 2 == 0 { 0.66 } else { 0.42 } } else if i % 2 == 0 { 0.40 } else { 0.22 }, z[0] + i as f64 * h);
        for u in [[s.u0(0.02), w], [s.l - w, s.u1(0.02)]] { k.quad(s, "Stone", u, [y + 0.02, y + h - 0.02], 0.02) }
    }
}
/// A sill to each window: its face and its top.
fn sills(k: &mut Kit, s: &Side, cols: &[V2], rows: &[V2]) {
    if k.m.l == 2 || cols.is_empty() { return }
    // (from the middle distance one thin line for each row, as much stone as its sills)
    if k.m.l == 1 && cols.len() > 2 { let u = [cols[0][0] - 0.08, cols[cols.len() - 1][1] + 0.08]; let h = 0.17 * cols.len() as f64 * (cols[0][1] - cols[0][0] + 0.16) / (u[1] - u[0]); for r in rows { k.quad(s, "Stone", u, [r[0] - h, r[0]], 0.03) } return }
    for r in rows { for c in cols {
        let u = [c[0] - 0.08, c[1] + 0.08];
        if k.m.l == 1 { k.quad(s, "Stone", u, [r[0] - 0.17, r[0]], 0.03); continue }
        // (high up a flat one does)
        if r[0] > 42.0 { k.quad(s, "Stone", u, [r[0] - 0.15, r[0]], 0.05); continue }
        k.quad(s, "Stone", u, [r[0] - 0.13, r[0]], 0.07);
        k.strip(s, "Stone", Some(u), 0.0, 0.07, r[0], true);
        if s.street() && r[0] < 16.0 { k.strip(s, "Stone", Some(u), 0.0, 0.07, r[0] - 0.13, false) }
    } }
}
/// A carved panel under a window: a frame round a sunk field with a boss.
fn panel(k: &mut Kit, s: &Side, u: V2, z: V2) {
    if z[1] - z[0] < 0.3 { return }
    k.quad(s, "Stone", u, z, 0.03);
    if !k.m.near() { return }
    k.quad(s, "Carve", [u[0] + 0.12, u[1] - 0.12], [z[0] + 0.12, z[1] - 0.12], 0.034);
    let (c, y, r) = ((u[0] + u[1]) / 2.0, (z[0] + z[1]) / 2.0, ((z[1] - z[0]) / 2.0 - 0.16).max(0.08));
    k.m.poly("Stone", &[[c, y - r], [c + r * 1.4, y], [c, y + r], [c - r * 1.4, y]].map(|p| s.at(p[0], 0.05, p[1])));
}
/// A flat stone frame round one window.
fn surround(k: &mut Kit, s: &Side, c: V2, r: V2) {
    let t = 0.24;
    for u in [[c[0] - t, c[0]], [c[1], c[1] + t]] { k.quad(s, "Stone", u, [r[0] - 0.3, r[1]], 0.045) }
    k.quad(s, "Stone", [c[0] - t, c[1] + t], [r[1], r[1] + 0.34], 0.045);
    if k.m.near() { k.bx(s, "Stone", [c[0] - t - 0.10, c[1] + t + 0.10], [0.0, 0.24], [r[1] + 0.34, r[1] + 0.48], "k") }
}
/// A small balcony of stone: a slab on two brackets and a front with sunk panels.
fn balcony(k: &mut Kit, s: &Side, u: V2, z: f64) {
    let o = 0.62;
    if k.m.l == 2 { k.quad(s, "Stone", u, [z - 0.18, z + 0.86], 0.3); return }
    k.bx(s, "Stone", u, [0.0, o + 0.06], [z - 0.18, z], "k");
    k.bx(s, "Stone", u, [0.0, o], [z, z + 0.84], "kb");
    if !k.m.near() { return }
    k.strip(s, "Carve", Some([u[0] + 0.12, u[1] - 0.12]), 0.02, o - 0.12, z + 0.845, true);
    let n = ((u[1] - u[0]) / 0.42).round().max(2.0) as usize;
    let one = (u[1] - u[0] - 0.16) / n as f64;
    for i in 0..n { let x = u[0] + 0.08 + one * i as f64; k.quad(s, "Carve", [x + 0.07, x + one - 0.07], [z + 0.14, z + 0.68], o + 0.006) }
    for x in [u[0] + 0.18, u[1] - 0.18] { k.bx(s, "Stone", [x - 0.11, x + 0.11], [0.0, 0.42], [z - 0.62, z - 0.18], "kt") }
}
fn cornice(k: &mut Kit, ss: &[Side], z: f64, big: f64) -> f64 {
    if k.m.l == 2 { return k.ledge(ss, "Stone", z - 0.22, 0.0, &[[0.32, 0.36 * big]]) }
    k.ledge(ss, "Stone", z - 0.40, 0.0, &[[0.18, 0.10 * big], [0.18, 0.24 * big], [0.14, 0.36 * big]])
}

// ------------------------------------------------------------------------------------------------------------ steps
/// The top of a step: a cornice, a parapet, a stone gable on every front and a stone post on every corner.
/// Without gables it ends in a plain parapet of stone, a little higher in the middle.
fn terrace(k: &mut Kit, ring: &[V2], ss: &[Side], f: i32, high: f64, deep: bool, gables: bool) -> f64 {
    let z = k.z(f);
    let y = cornice(k, ss, z, 1.0);
    k.roof(ring, z, y - z + if gables { 0.80 } else { 1.0 }, if gables { "Wall" } else { "Trim" }, "Stone", "Roof", deep);
    for s in ss {
        if short(s) || s.l < 5.0 { continue }
        if !gables {
            if s.l < 9.0 { continue }
            let (h, t) = ((s.l * 0.15).clamp(1.6, 4.6), y + 1.0 + cl(high * 0.24, 0.45, 0.8));
            k.gable(s, "Trim", "Stone", y - 0.02, &[[s.l / 2.0 - h, t], [s.l / 2.0 + h, t]], [-0.42, 0.09]);
            if k.m.mid() { let o = s.out(0.0); let o = Side { a: o.p(0.0, 0.09), ..o }; let n = (h / 1.3).round().max(1.0) as usize; for i in 0..n { let c = s.l / 2.0 - h + 2.0 * h * (i as f64 + 0.5) / n as f64; let w = h / n as f64 - 0.22; panel(k, &o, [c - w, c + w], [y + 0.28, t - 0.22]) } }
            continue
        }
        // (one in the middle of an ordinary front, more on a long one)
        let n = (s.l / 17.0).round().max(1.0) as usize;
        for i in 0..n { gable(k, s, s.l * (i as f64 + 0.5) / n as f64, (s.l / n as f64 * 0.15).clamp(1.15, 2.1), y, high) }
    }
    let (h, tip) = if gables { (cl(high * 0.75, 1.2, 2.6), 2.6) } else { (1.35, 0.55) };
    if ss.len() == 8 { for s in ss.iter().filter(|s| s.o[0].abs() > 0.3 && s.o[1].abs() > 0.3) { let e = (s.l * 0.36).min(0.62); post(k, s, s.l / 2.0, e, [-1.1, 0.10], [z - 1.2, y + h], tip, "Stone") } }
    else { for s in ss { let e = 0.52; let c = Side { a: s.p(e - 0.10, 0.0), ..*s }; post(k, &c, 0.0, e, [-2.0 * e + 0.10, 0.10], [z - 0.9, y + h], tip, "Stone") } }
    y
}
/// A square post on a wall with a pointed stone on it: `c` along the wall, `e` half its width, the stone `tip` times as high.
#[allow(clippy::too_many_arguments)]
fn post(k: &mut Kit, s: &Side, c: f64, e: f64, w: V2, z: V2, tip: f64, mat: &str) {
    let (u, mid) = ([c - e, c + e], (w[0] + w[1]) / 2.0);
    if k.m.l == 2 && e < 0.3 { return }
    k.bx(s, mat, u, w, [z[0], z[1]], if k.m.mid() || mat == "Stone" { "bt" } else { "kbt" });
    let o = k.m.pick(0.08, 0.06, 0.0);
    if k.m.mid() { k.bx(s, mat, [u[0] - o, u[1] + o], [w[0] - o, w[1] + o], [z[1] - 0.02, z[1] + 0.18], if k.m.near() { "" } else { "b" }) }
    let (y, h) = (z[1] + if k.m.mid() { 0.16 } else { 0.0 }, e * tip);
    let foot = [s.p(u[0], w[1]), s.p(u[1], w[1]), s.p(u[1], w[0]), s.p(u[0], w[0])];
    if k.m.l == 2 { for i in 0..4 { let t = at(s.p(c, mid), y + h); k.m.poly(mat, &[at(foot[i], y), at(foot[(i + 1) % 4], y), t]) } return }
    let tip = [s.p(c - 0.07, mid + 0.07), s.p(c + 0.07, mid + 0.07), s.p(c + 0.07, mid - 0.07), s.p(c - 0.07, mid - 0.07)];
    k.m.loft(mat, &foot, &tip, y, y + h);
    if k.m.near() { let t = tip.map(|p| at(p, y + h)); k.m.poly(mat, &t) }
}
/// A gable from afar: its front, and a back that leans on it, so that nothing is open on top. `z`: its foot, its eaves, its tip.
fn slab(k: &mut Kit, s: &Side, z: V3, u: V3, w: V2) {
    let p = [[u[0], z[0]], [u[2], z[0]], [u[2], z[1]], [u[1], z[2]], [u[0], z[1]]];
    k.m.poly("Trim", &p.map(|q| s.at(q[0], w[1], q[1])));
    if w[1] - w[0] < 0.01 { return }
    let mut i = 0;
    let mut b = p.map(|q| { i += 1; s.at(q[0], if i > 2 { w[1] } else { w[0] }, q[1]) });
    b.reverse();
    k.m.poly("Trim", &b);
}
/// A stone gable that stands on a parapet, with a tall arched window in it.
fn gable(k: &mut Kit, s: &Side, c: f64, half: f64, z: f64, high: f64) {
    let (a, b) = (c - half, c + half);
    let e = half * 0.26;
    let sh = z + high * 0.52;
    if k.m.l == 2 { slab(k, s, [z - 0.02, sh, z + high + half * 0.35], [a, c, b], [-0.40, 0.10]) }
    else { k.gable(s, "Trim", "Stone", z - 0.02, &[[a, sh], [a + e, sh], [c, z + high + half * 0.35], [b - e, sh], [b, sh]], [-0.40, 0.10]) }
    let w = half * 0.42;
    let r = Hole { u: [c - w, c + w], z: [z + 0.30, z + high * 0.74], arch: w };
    if k.m.mid() { let o = Side { a: s.p(0.0, 0.10), ..*s }; k.framed(&o, &r, 0.14, 0.16, "Stone", &Win { panes: Panes::Leaves(if half > 1.5 { 2 } else { 1 }), bar: 0.06, ..WIN }) }
    else { k.pane(s, "Glass", r.u, [r.z[0], r.z[1] - w * 0.4], 0.13, 0.0) }
}

// ------------------------------------------------------------------------------------------------------------ the crowns
/// Floors of a stage in stone: plain windows below, tall arches over the last two.
fn stage(k: &mut Kit, s: &Side, f: Range<i32>, edge: f64) -> f64 {
    let (z0, z1) = (k.z(f.start), k.z(f.end));
    let tall = (f.end - f.start).min(2);
    let mid = f.end - tall;
    let m = ((s.l - 2.0 * edge) / 2.55).round().max(1.0) as usize;
    let one = (s.l - 2.0 * edge) / m as f64;
    let w = (one * 0.62).min(1.62);
    let cols: Vec<V2> = (0..m).map(|i| { let c = edge + (i as f64 + 0.5) * one; [c - w / 2.0, c + w / 2.0] }).collect();
    let y = if mid > f.start {
        let z = k.z(mid);
        k.windows(s, &Grid { u: s.span(0.0), z: [z0, z - 0.1], cols: &cols, rows: &k.rows(f.start, mid, SILL, HEAD), win: &Win { deep: 0.24, bar: 0.075, ..WIN }, ..GRID });
        sills(k, s, &cols, &k.rows(f.start, mid, SILL, HEAD));
        k.heads(s, "Stone", &cols, &k.rows(f.start, mid, SILL, HEAD), 0.10, 0.17);
        z - 0.1
    } else { z0 };
    if tall == 0 { return z0 }
    let holes: Vec<Hole> = cols.iter().map(|c| Hole { u: *c, z: [y + 0.80, z1 - 0.95], arch: w / 2.0 }).collect();
    let win = Win { panes: Panes::Leaves(if w > 1.2 { 2 } else { 1 }), bar: 0.075, sill: "Stone", over: Over::Ring("Stone", 0.24), ..WIN };
    k.tall(s, &Tall { mat: "Trim", back: "Carve", u: s.span(0.0), z: [y, z1 - 0.3], w: 0.0, deep: 0.34, low: 0.0, win: &win }, &holes, &k.rows(mid, f.end, SILL + 0.04, HEAD));
    z1
}
/// The eight-sided stage with a buttress on each corner, and the steeple on it.
fn crown8(k: &mut Kit, a: f64, f: Range<i32>) {
    let (z, big) = (k.z(f.end), a > 3.2);
    let ring = eight(a);
    let ss = sides(&ring);
    if !f.is_empty() { for s in &ss { stage(k, s, f.clone(), 0.45); } k.area(&ring, f.end - f.start) }
    else { for s in &ss { k.quad(s, "Trim", s.span(0.0), [z - 0.4, z], 0.0) } }
    let y = cornice(k, &ss, z, 1.2);
    // (from afar the roof hides the inside of its parapet)
    if k.m.l == 2 { for s in &ss { k.quad(s, "Trim", s.span(0.0), [z, y + 0.62], 0.0); k.strip(s, "Stone", None, -1.0, 0.06, y + 0.62, true) } }
    else { k.roof(&ring, z, y - z + 0.62, "Trim", "Stone", "Roof", true) }
    // the buttresses, thicker below, each with a pointed stone over the parapet
    let e = cl(a * 0.055, 0.18, 0.52);
    let low = if f.is_empty() { z - 0.5 } else { k.z(f.start) };
    for i in 0..8 {
        let p = ring[i];
        let l = p[0].hypot(p[1]);
        let o = [p[0] / l, p[1] / l];
        let s = Side { a: p, d: [-o[1], o[0]], o, l: 1.0, e: [0.0; 2] };
        let mid = low + (z - low) * 0.52;
        if big && k.m.mid() && mid - low > 2.0 { k.bx(&s, "Trim", [-e, e], [-0.2, e * 2.6], [low, mid], "kbt"); slope(k, &s, "Stone", [-e, e], [e * 1.5, e * 2.6], [mid, mid + e * 1.8]) }
        post(k, &s, 0.0, e, [-e * 0.9, e * 1.5], [low, y + 0.62 + a * 0.16], 2.6, "Trim");
    }
    // the steeple: a skirt that flares, then straight up
    let r0 = a - 0.62;
    if r0 < 0.6 { return }
    let high = 2.0 * a * if a < 4.0 { 1.62 } else { 1.48 };
    let (r1, r2) = (r0 * 0.86, (r0 * 0.145).max(0.42));
    let (z1, z2) = (z + high * 0.13, z + high);
    k.m.loft("Slate", &eight(r0), &eight(r1), z, z1);
    k.m.loft("Slate", &eight(r1), &eight(r2), z1, z2);
    let s1 = sides(&eight(r1));
    let slope = (z2 - z1) / (r1 - r2);
    if k.m.mid() {
        let (o, m, t) = (eight(r0), eight(r1), eight(r2));
        let w = cl(a * 0.036, 0.14, 0.30);
        for i in 0..8 { k.beam(at(o[i], z), at(m[i], z1), w, "Rib"); k.beam(at(m[i], z1), at(t[i], z2), w, "Rib") }
        // thin lines across it, where its courses are
        if k.m.near() { for j in 1..9 { let t = j as f64 / 9.0; let r = r1 + (r2 - r1) * t; let ss = sides(&eight(r + 0.03)); for s in &ss { let y = z1 + (z2 - z1) * t; k.quad(s, "Rib", s.span(0.0), [y, y + 0.09], 0.0) } } }
    }
    // two level rows of dormers on the middle of the sides: at its foot stone ones on the four fronts and as high ones of metal
    // between them, and a smaller one on every side over them
    let s0 = sides(&eight(a));
    let hd = cl(a * 0.135, 0.42, 1.8);
    for (i, s) in s0.iter().enumerate() {
        let (c, c1) = (s.l / 2.0, s1[i].l / 2.0);
        let eaves = y + high * 0.15;
        if i % 2 == 0 { lucarne(k, s, c, cl(s.l * 0.25, 0.55, 2.4), [z + 0.1, eaves, eaves + cl(a * 0.23, 0.8, 2.7)], a - r1, z1, slope, "Slate") }
        if a < 2.6 { continue }
        if i % 2 == 1 { let out = high * 0.035 / slope; k.dormer(&s1[i], c1, z1, slope, out, hd * 0.92, hd * 1.45, "Slate", "Rib") }
        if big && k.m.mid() { k.dormer(&s1[i], c1, z1, slope, high * 0.27 / slope, hd * 0.66, hd * 1.35, "Slate", "Rib") }
    }
    lantern(k, [0.0, 0.0], r2, z2, ["Slate", "Rib"]);
}
/// A sloping top of a buttress between two distances from a wall.
fn slope(k: &mut Kit, s: &Side, mat: &str, u: V2, w: V2, z: V2) {
    k.m.quad(mat, s.at(u[0], w[1], z[0]), s.at(u[1], w[1], z[0]), s.at(u[1], w[0], z[1]), s.at(u[0], w[0], z[1]));
    k.m.poly(mat, &[s.at(u[1], w[1], z[0]), s.at(u[1], w[0], z[0]), s.at(u[1], w[0], z[1])]);
    k.m.poly(mat, &[s.at(u[0], w[0], z[0]), s.at(u[0], w[1], z[0]), s.at(u[0], w[0], z[1])]);
}
/// A stone dormer that stands on the wall `s` itself and reaches back to a steep roof: the roof's straight part starts `back`
/// metres behind the wall at `zs` and rises `up` a metre. `z`: its foot, its eaves, its tip.
#[allow(clippy::too_many_arguments)]
fn lucarne(k: &mut Kit, s: &Side, c: f64, half: f64, z: V3, back: f64, zs: f64, up: f64, slate: &str) {
    let far = |y: f64| -back - ((y - zs) / up).max(0.0);
    let (a, b, t) = (c - half, c + half, k.m.pick(0.38, 0.38, -0.10));
    let v = |u: f64, w: f64, z: f64| s.at(u, w, z);
    if k.m.l == 2 { slab(k, s, z, [a, c, b], [-t, 0.10]) } else { k.gable(s, "Trim", "Stone", z[0], &[[a, z[1]], [c, z[2]], [b, z[1]]], [-t, 0.10]) }
    k.m.poly("Trim", &[v(a, far(z[0]), z[0]), v(a, -t, z[0]), v(a, -t, z[1]), v(a, far(z[1]), z[1])]);
    k.m.poly("Trim", &[v(b, -t, z[0]), v(b, far(z[0]), z[0]), v(b, far(z[1]), z[1]), v(b, -t, z[1])]);
    k.m.quad(slate, v(a, -t, z[1]), v(c, -t, z[2]), v(c, far(z[2]), z[2]), v(a, far(z[1]), z[1]));
    k.m.quad(slate, v(c, -t, z[2]), v(b, -t, z[1]), v(b, far(z[1]), z[1]), v(c, far(z[2]), z[2]));
    let w = half * 0.50;
    let h = Hole { u: [c - w, c + w], z: [z[0] + (z[1] - z[0]) * 0.30, z[1] + (z[2] - z[1]) * 0.12], arch: w };
    let f = Side { a: s.p(0.0, 0.10), ..*s };
    if k.m.l == 2 { k.pane(&f, "Glass", h.u, [h.z[0], h.z[1] - w * 0.4], 0.09, 0.0); return }
    k.framed(&f, &h, 0.14, 0.15, "Stone", &Win { panes: Panes::Leaves(if w > 0.6 { 2 } else { 1 }), bar: 0.06, ..WIN });
}
/// The short lantern on a steep roof: eight posts round dark louvres, a small steep cap with a ball.
fn lantern(k: &mut Kit, p: V2, r: f64, z: f64, [slate, rib]: [&str; 2]) {
    let ring = |r: f64| -> Vec<V2> { eight(r).iter().map(|q| [q[0] + p[0], q[1] + p[1]]).collect() };
    let h = cl(r * 1.9, 0.9, 3.2);
    let (o, l) = (r + cl(r * 0.25, 0.12, 0.35), z + 0.28);
    k.m.prism(rib, &ring(o), z - 0.12, l, Some(rib), if k.m.mid() { Some(rib) } else { None });
    k.m.prism("Louver", &ring(r * 0.80), l, l + h, None, None);
    if k.m.mid() { let w = cl(r * 0.16, 0.10, 0.22); for q in ring(r * 0.90) { k.m.bx(rib, q[0] - w, q[1] - w, l, q[0] + w, q[1] + w, l + h, "tb") } }
    if k.m.near() { for j in 1..6 { let y = l + h * j as f64 / 6.0; k.m.prism(rib, &ring(r * 0.83), y, y + 0.05, None, None) } }
    let t = l + h;
    k.m.prism(rib, &ring(o), t, t + 0.22, None, if k.m.mid() { Some(rib) } else { None });
    k.m.loft(slate, &ring(o), &ring(r * 0.62), t + 0.22, t + 0.22 + r * 0.75);
    k.m.loft(slate, &ring(r * 0.62), &ring(0.07), t + 0.22 + r * 0.75, t + 0.22 + r * 2.5);
    if k.m.near() { let y = t + r * 2.5; let b = cl(r * 0.16, 0.12, 0.26); k.m.loft(rib, &ring(0.06), &ring(b), y, y + b); k.m.loft(rib, &ring(b), &ring(0.03), y + b, y + 2.6 * b) }
}
/// The square stage between stone buttresses, and on it, behind a parapet, a steep square roof on a low stone wall of its own.
fn crown4(k: &mut Kit, r: [f64; 4], f: Range<i32>) {
    let z = k.z(f.end);
    let ring = block(r, 0.0);
    let ss = sides(&ring);
    let w = (r[2] - r[0]).min(r[3] - r[1]);
    // the buttresses: square ones that clasp the corners and end in a slope under the eaves
    let (e, o) = (cl(w * 0.062, 0.40, 1.05), cl(w * 0.022, 0.16, 0.34));
    if !f.is_empty() { for s in &ss { stage(k, s, f.clone(), e + 0.35); } k.area(&ring, f.end - f.start) }
    else { for s in &ss { k.quad(s, "Trim", s.span(0.0), [z - 0.4, z], 0.0) } }
    let low = if f.is_empty() { z - 0.5 } else { k.z(f.start) };
    let y1 = z - 1.55;
    if y1 - low > 1.5 { for c in &ring {
        let at = |o: f64| { let (x, y) = (c[0].signum(), c[1].signum()); let (a, b) = (c[0] + x * o, c[1] + y * o); let (p, q) = (c[0] - x * e, c[1] - y * e); block([a.min(p), b.min(q), a.max(p), b.max(q)], 0.0) };
        k.m.prism("Trim", &at(o), low, y1, None, None);
        if k.m.mid() { k.m.prism("Stone", &at(o + 0.06), y1 - 0.02, y1 + 0.16, Some("Stone"), Some("Stone")) }
        k.m.loft("Stone", &at(o), &at(0.01), y1 + if k.m.mid() { 0.14 } else { 0.0 }, y1 + 0.95);
    } }
    let y = cornice(k, &ss, z, 1.3);
    k.roof(&ring, z, y - z + 0.95, "Trim", "Stone", "Roof", true);
    // (sunk panels along the parapet, over each window)
    if k.m.mid() { for s in &ss { let n = ((s.l - 2.0 * e) / 2.55).round().max(1.0) as usize; let one = (s.l - 2.0 * e) / n as f64; for i in 0..n { let c = e + one * (i as f64 + 0.5); k.quad(s, "Carve", [c - one * 0.36, c + one * 0.36], [y + 0.22, y + 0.72], 0.012) } } }
    // the low wall under the roof
    let q = grow(r, -(w * 0.10).max(0.55));
    let foot = w - 2.0 * (w * 0.10).max(0.55);
    if foot < 1.2 { return }
    let wall = cl(w * 0.10, 0.7, 1.9);
    let qs = sides(&block(q, 0.0));
    for s in &qs { k.quad(s, "Trim", s.span(0.0), [z, z + wall], 0.0) }
    let z1 = k.ledge(&qs, "Stone", z + wall, 0.0, &[[0.16, 0.10], [0.20, 0.30]]);
    // the roof: straight up to a small flat with the lantern
    let (run, high) = (foot * 0.415, w * 1.20);
    let top = k.hip(q, z1, 0.0, run, high, "Slate", "Rib", 1.15);
    let slope = high / run;
    if k.m.mid() { let (o, t) = (block(q, 0.0), block(top, 0.0)); let w = cl(w * 0.02, 0.14, 0.30); for i in 0..4 { k.beam(at(o[i], z1), at(t[i], z1 + high), w, "Rib") } }
    let ts = sides(&block(top, 0.0));
    let e = k.steps(&ts, "Rib", z1 + high, 0.0, &[[0.16, 0.10], [0.22, 0.24]]);
    k.m.poly("Rib", &block(grow(top, 0.02), 0.0).iter().map(|p| at(*p, e)).collect::<Vec<_>>());
    lantern(k, [0.0, 0.0], ((top[2] - top[0]).min(top[3] - top[1]) / 2.0 * 0.80).max(0.4), e, ["Slate", "Rib"]);
    // on the middle of each side a stone dormer on the low wall, and a smaller one of metal over it
    for s in &qs {
        let half = cl(w * 0.088, 0.55, 2.6);
        let eaves = z1 + high * 0.13;
        lucarne(k, s, s.l / 2.0, half, [z + wall * 0.6, eaves, eaves + half * 1.15], 0.02, z1, slope, "Slate");
        if w > 6.0 { k.dormer(s, s.l / 2.0, z1, slope, high * 0.36 / slope, half * 0.64, half * 1.30, "Slate", "Rib") }
    }
}
/// Three floors under one steep roof with cut corners: a row of windows to each, a low roof over it, and a lantern in its middle.
fn mansard(k: &mut Kit, r: [f64; 4], c: f64, f: Range<i32>, [slate, rib]: [&str; 2]) {
    let rows = f.end - f.start;
    let ring = oct(r, c);
    let ss = sides(&ring);
    let w = (r[2] - r[0]).min(r[3] - r[1]);
    let z = k.z(f.start);
    let y = cornice(k, &ss, z, 1.5);
    if rows == 0 { k.roof(&ring, z, y - z + 0.7, "Wall", "Stone", "Roof", false); return }
    let e = y + 0.55;
    k.roof(&ring, z, e - z, "Trim", "Stone", "Roof", true);
    let q = grow(r, -0.50);
    // (a floor under the roof is a little higher than the others)
    let one = FL + cl(w * 0.03, 0.0, 0.75);
    let high = rows as f64 * one + 0.3;
    let run = (w * 0.17).min(high * 0.25);
    let on = |t: f64| cuts(grow(q, -run * t), (c - 0.29).max(0.05) + run * t * 0.35);
    k.m.loft(slate, &on(0.0), &on(1.0), z, z + high);
    let slope = high / run;
    k.area(&on(0.5), rows);
    let thick = cl(w * 0.014, 0.16, 0.30);
    if k.m.mid() { let (a, b) = (on(0.0), on(1.0)); for i in 0..a.len() { k.beam(at(a[i], z), at(b[i], z + high), thick, rib) } }
    for j in 0..rows {
        let y = z + one * j as f64 + if j == 0 { 0.0 } else { 0.45 };
        let now = sides(&on((y - z) / high));
        // a line of metal under each row
        if j > 0 && k.m.mid() { k.steps(&now, rib, y - 0.22, 0.0, &[[0.18, 0.13]]); }
        for (s, o) in now.iter().zip(&ss) {
            if s.l < 1.6 { continue }
            let half = [0.86f64, 0.84, 0.66][j.min(2) as usize].min(s.l * 0.3);
            let n = if s.l < 4.0 { 1 } else { ((s.l - 0.8) / PITCH * [1.0, 0.85, 0.6][j.min(2) as usize]).round().max(1.0) as usize };
            for i in 0..n {
                let c = 0.4 + (s.l - 0.8) * (i as f64 + 0.5) / n as f64;
                if k.m.l == 2 && j == 2 { continue }
                if k.m.l == 2 && j == 0 {
                    // (from afar the front of each and its two slopes)
                    let (c, t) = (c + (o.l - s.l) / 2.0, e + 1.75);
                    let (a, b, tip) = (c - half, c + half, t + half * 0.8);
                    let back = |y: f64| -0.50 - (y - z) / slope;
                    k.m.poly("Trim", &[o.at(a, 0.1, e - 0.05), o.at(b, 0.1, e - 0.05), o.at(b, 0.1, t), o.at(c, 0.1, tip), o.at(a, 0.1, t)]);
                    k.m.quad(slate, o.at(a, 0.1, t), o.at(c, 0.1, tip), o.at(c, back(tip), tip), o.at(a, back(t), t));
                    k.m.quad(slate, o.at(c, 0.1, tip), o.at(b, 0.1, t), o.at(b, back(t), t), o.at(c, back(tip), tip));
                    k.pane(o, "Glass", [c - half * 0.5, c + half * 0.5], [e + 0.45, t], 0.13, 0.0);
                }
                else if j == 0 { let t = e + 1.75; lucarne(k, o, c + (o.l - s.l) / 2.0, half, [e - 0.05, t, t + half * 0.8], 0.50, z, slope, slate) }
                else { k.dormer(s, c, y, slope, 0.02, half, [0.0, 2.05, 1.45][j.min(2) as usize], slate, rib) }
            }
        }
    }
    // the edge of the steep part, a low roof, and the lantern on a drum
    let top = sides(&on(1.0));
    let y = k.ledge(&top, rib, z + high - 0.05, 0.0, &[[0.18, 0.10], [0.22, 0.28], [0.12, 0.38]]);
    let p = grow(q, -run);
    let h = (p[2] - p[0]).min(p[3] - p[1]) / 2.0;
    let l = cl(h * 0.36, 0.45, (z * 0.026).min(2.6));
    let (rise, c1) = (cl((h - l) * 0.42, 0.0, 3.4), (c - 0.29).max(0.05) + run * 0.35);
    let into = (h - l - 0.5).max(0.05);
    let (a, b) = (cuts(p, c1), cuts(grow(p, -into), cl(c1, 0.05, (l + 0.5) * 0.5858)));
    k.m.loft(slate, &a, &b, y, y + rise);
    if k.m.mid() { for i in 0..8 { k.beam(at(a[i], y), at(b[i], y + rise), thick, rib) } }
    k.m.poly(rib, &b.iter().map(|p| at(*p, y + rise)).collect::<Vec<_>>());
    let (o, t) = (eight(l + 0.30), y + rise);
    k.m.prism(rib, &o, t - 0.02, t + 0.9, Some(rib), None);
    lantern(k, [0.0, 0.0], l, t + 1.0, [slate, rib])
}
// ------------------------------------------------------------------------------------------------------------ the street
/// The bays of the street level: an odd number of them on the main front, with the door in the middle one.
fn bays(s: &Side) -> Vec<V2> {
    let x = (s.l - 1.6) / 4.25;
    let n = if s.main() { 2 * ((x - 1.0) / 2.0).round().max(0.0) as usize + 1 } else { round_even(x).max(1.0) as usize };
    let one = (s.l - 1.6) / n as f64;
    (0..n).map(|i| [0.8 + one * i as f64, 0.8 + one * (i + 1) as f64]).collect()
}
/// The limestone floors. 1: a lobby behind arched windows; 2: shops under awnings; 3: arches two floors tall with a dining room.
fn foot(k: &mut Kit, ss: &[Side], ground: u8, base: i32) {
    let top = k.z(base) - 0.42;
    let two = ground == 3 && base > 1;
    let low = if two { k.z(2) - 0.42 } else { GH.min(top) };
    if base > if two { 2 } else { 1 } { k.ledge(ss, "Stone", low - 0.02, OUT, &[[0.14, 0.08], [0.14, 0.18]]); }
    for s in ss {
        let u = s.span(OUT);
        if short(s) { k.quad(s, "Base", u, [0.0, top], OUT); if k.m.mid() { k.bx(s, "Foot", s.span(OUT + 0.06), [OUT, OUT + 0.06], [0.0, 0.62], "kb") } continue }
        if !s.street() {
            let cols = singles(s);
            let rows = [vec![[1.3, 3.7]], k.rows(1, base, SILL, HEAD)].concat();
            k.windows(s, &Grid { mat: "Base", u, z: [0.0, top], w: OUT, cols: &cols, rows: &rows, win: &Win { deep: 0.28, ..WIN }, ..GRID });
            continue;
        }
        street(k, s, ground, two, low);
        let from = if two { 2 } else { 1 };
        if base <= from { continue }
        // the floors over it: windows in stone frames, the last row under round arches
        let y = low + if k.m.l == 2 { 0.25 } else { 0.26 };
        let cols = singles(s);
        let win = Win { deep: 0.28, bar: 0.075, sill: "Stone", ..WIN };
        let last = if base - from > 1 { base - 1 } else { base };
        if last > from { k.windows(s, &Grid { mat: "Base", u, z: [y, k.z(last)], w: OUT, cols: &cols, rows: &k.rows(from, last, SILL, HEAD), win: &Win { trim: "Stone", trim_w: 0.17, ..win }, ..GRID }) }
        if last < base { let r = k.rows(last, base, SILL - 0.06, HEAD - 0.05); k.arches(s, &Grid { mat: "Base", u, z: [k.z(last), top], w: OUT, cols: &cols, rows: &r, win: &Win { over: Over::Ring("Stone", 0.22), ..win }, ..GRID }, 0.5) }
    }
}
fn street(k: &mut Kit, s: &Side, ground: u8, two: bool, low: f64) {
    let b = bays(s);
    let mid = if s.main() { b.len() / 2 } else { usize::MAX };
    let u = s.span(OUT);
    let inner = s.out(OUT);
    let shift = -s.u0(OUT);
    // (measured along the face of the limestone)
    let b: Vec<V2> = b.iter().map(|b| [b[0] + shift, b[1] + shift]).collect();
    let side = inner;
    let _ = u;
    let half = |b: &V2, most: f64| ((b[1] - b[0]) / 2.0 - 0.55).clamp(0.5, most);
    let c = |b: &V2| (b[0] + b[1]) / 2.0;
    let door = Entry { wide: 3.0, head: 1.25, frame: "Iron", stone: "Stone", cover: Cover::None, lamps: true, ..ENTRY };
    let mut free: Vec<V2> = vec![];
    if two {
        let (head, y) = (low - 0.75, GH - 0.55);
        let holes: Vec<Hole> = b.iter().enumerate().map(|(i, b)| { let h = half(b, 1.6); Hole { u: [c(b) - h, c(b) + h], z: [if i == mid { 0.0 } else { 0.62 }, head], arch: h } }).collect();
        let rows = [[0.62, y], [GH + 0.35, head]];
        let win = Win { panes: Panes::Leaves(3), frame: "Iron", bar: 0.09, glass: "Lobby", over: Over::Ring("Stone", 0.32), ..WIN };
        k.tall(&side, &Tall { mat: "Base", back: "Iron", u: side.span(0.0), z: [0.0, low], w: 0.0, deep: 0.55, low: 0.0, win: &win }, &holes, &rows);
        for (i, h) in holes.iter().enumerate() {
            if i == mid { free.push(h.u); k.doorway(&side, h.mid(), 1.45f64.min(h.w() / 2.0 - 0.05), -0.55, 3.7, 0.34, "Iron"); marquee(k, &side, h.mid(), h.w() / 2.0 + 0.7, 4.0) }
            else if k.m.mid() { rail(k, &side, [h.u[0] + 0.02, h.u[1] - 0.02], -0.10, 0.62) }
        }
        if k.m.near() { for w in b.windows(2) { let x = w[0][1]; k.lamps(&side, &[x], 0.0, 2.7) } }
    } else {
        let shops = ground == 2;
        let holes: Vec<Hole> = b.iter().enumerate().map(|(i, b)| {
            if i == mid { let e = door.wide.min(b[1] - b[0] - 1.1) / 2.0; return hole([c(b) - e, c(b) + e], 0.0, low - door.head) }
            if shops { let h = (b[1] - b[0]) / 2.0 - 0.42; return hole([c(b) - h, c(b) + h], 0.0, low - 0.72) }
            let h = half(b, 1.25); Hole { u: [c(b) - h, c(b) + h], z: [0.95, low - 0.62], arch: h }
        }).collect();
        if k.m.mid() || shops { k.panel(&side, "Base", side.span(0.0), [0.0, low], 0.0, &holes) }
        else { let flat: Vec<Hole> = holes.iter().map(|h| Hole { z: [h.z[0], h.z[1] - h.arch * 0.42], arch: 0.0, ..*h }).collect(); k.panel(&side, "Base", side.span(0.0), [0.0, low], 0.0, &flat) }
        for (i, h) in holes.iter().enumerate() {
            if i == mid { free.push([h.u[0] - 0.45, h.u[1] + 0.45]); k.entrance(&side, h, 0.0, "Stone", &door); marquee(k, &side, h.mid(), h.w() / 2.0 + 1.0, 3.35); if !k.m.near() { k.cheeks(&side, "Stone", h.u, [-0.3, 0.0], [0.0, h.z[1]]) } }
            else if shops { free.push(h.u); k.shop(&side, h, 0.0, "Base", &Shop { frame: "Iron", foot: "Foot", awning: "Awning", pane: 1.5, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
            else {
                let win = Win { panes: Panes::Leaves(2), frame: "Iron", bar: 0.09, deep: 0.36, sill: "Stone", glass: "Lobby", over: Over::Ring("Stone", 0.30), ..WIN };
                if k.m.l == 2 { k.pane(&side, "Lobby", [h.u[0] - 0.3, h.u[1] + 0.3], [h.z[0] - 0.4, h.z[1] - h.arch * 0.42 + 0.1], -0.36, 0.0) } else { k.win(&side, h, 0.0, "Base", &win) }
                if k.m.near() { panel(k, &side, [h.u[0], h.u[1]], [0.68, 0.80]) }
            }
        }
    }
    // the dark foot of the wall, and a joint in the stone at every course close up
    if k.m.mid() { let mut x = side.u0(0.06); free.push([side.u1(0.06); 2]); for h in free { if h[0] - x > 0.08 { k.bx(&side, "Foot", [x, h[0]], [0.0, 0.06], [0.0, 0.62], "kb") } x = h[1] } }
}
/// A low iron rail in front of a tall window.
fn rail(k: &mut Kit, s: &Side, u: V2, w: f64, z: f64) { if k.m.near() { let p = [s.at(u[0], w, z), s.at(u[1], w, z)]; k.rail(&p, 0.8, "Iron") } }
/// The iron marquee over the door: a broad flat roof on rods with a band of glass and a scalloped edge.
fn marquee(k: &mut Kit, s: &Side, c: f64, half: f64, z: f64) {
    let out = 1.5;
    let u = [c - half, c + half];
    k.marquee(s, u, 0.0, z, out, 0.30, "Iron");
    if !k.m.near() { return }
    // the edge: small upright plates along it, taller in the middle
    let n = (half * 2.0 / 0.42).round() as usize;
    let one = 2.0 * half / n as f64;
    for i in 0..n {
        let x = u[0] + one * (i as f64 + 0.5);
        let h = 0.20 + 0.28 * (1.0 - ((x - c) / half).abs()).powi(2) + if i % 2 == 0 { 0.06 } else { 0.0 };
        k.bx(s, "Iron", [x - one * 0.42, x + one * 0.42], [out - 0.05, out + 0.02], [z + 0.30, z + 0.30 + h], "b");
        k.quad(s, "Brass", [x - 0.05, x + 0.05], [z + 0.09, z + 0.21], out + 0.012);
    }
}
