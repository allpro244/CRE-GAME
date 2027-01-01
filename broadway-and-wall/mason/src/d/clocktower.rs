//! CLOCK TOWER OFFICE, after the Metropolitan Life Tower, One Madison Avenue (1909), and the Paramount Building, Times Square
//! (1927), New York: an upright tower like a bell tower. A stone base with tall arches, a plain shaft with windows in threes
//! between strong corners, a great clock in the middle of all four sides, an open arcade over a deep balcony, and a steep roof
//! with a small gilded cupola. Shapes: the bell tower with its pyramid; a top in steps with the clocks in it and a gilded globe; a
//! lower hipped roof with the clocks in stone gables. Every part has its size from the width of the tower.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::f64::consts::{FRAC_PI_2, TAU};
use std::ops::Range;

const GH: f64 = 6.0;
const FL: f64 = 3.6;
/// how far the strong corners and the piers between the windows stand out
const OUT: f64 = 0.34;
/// about so far from one group of windows to the next
const PITCH: f64 = 6.0;

/// How wide a strong corner is on a tower of this width.
fn corner(slim: f64) -> f64 { cl(slim * 0.145, 1.35, 4.2) }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    // (its windows are many: small ones by threes)
    k.lean = if k.lean > 0 { 2 } else { 1 };
    let (hw, hd, n) = (lot.w / 2.0 - 0.30 - OUT, lot.d / 2.0 - 0.30 - OUT, lot.floors as i32);
    let slim = 2.0 * hw.min(hd);
    let q = [-hw, -hd, hw, hd];
    let cw = corner(slim);
    let base = if n >= 22 && slim > 17.0 { 4 } else if n >= 12 { 3 } else if n >= 5 { 2 } else { 1 };
    k.foot(base);
    let ring = block(q, 0.0);
    let ss = sides(&ring);
    let z = foot(&mut k, &ss, cw, lot.ground, base);
    // (the top of a player's own steps keeps its clocks, in the low roof)
    let short = lot.step() && n >= base + 4;
    if lot.under || (n < 9 && !short) {
        // a leg of a larger building, or a low one: the shaft and a cornice
        for s in &ss { shaft(&mut k, s, cw, [z, k_z(n)], base..n) }
        let top = cornice(&mut k, &ss, k_z(n), 0.62);
        if lot.raised && !lot.under && slim > 4.0 {
            // (the last few floors of a player's own steps: no room for clocks, but the roof and its cupola)
            k.m.poly("Roof", &ring.iter().map(|p| at(*p, k_z(n))).collect::<Vec<_>>());
            pyramid(&mut k, q, top, 0.50, slim / 2.0 - cl(slim * 0.12, 0.8, 1.6), 1.45, 1, 0.0);
            k.area(&ring, n);
            return k.info;
        }
        k.roof(&ring, k_z(n), top - k_z(n) + 0.7, "Stone", "Stone", "Roof", false);
        k.area(&ring, n);
        return k.info;
    }
    match if n < 9 { 3 } else { lot.shape } {
        2 => stepped(&mut k, q, cw, z, base, n),
        3 => hipped(&mut k, q, cw, z, base, n),
        _ => campanile(&mut k, q, cw, z, base, n),
    }
    k.info.eaves = k_z(n);
    k.info
}
fn k_z(f: i32) -> f64 { if f <= 0 { 0.0 } else { GH + FL * (f - 1) as f64 } }

// ------------------------------------------------------------------------------------------------------------ the three tops
/// The bell tower: the clocks in the shaft's own wall, a balcony and an arcade over them, a steep pyramid.
fn campanile(k: &mut Kit, q: [f64; 4], cw: f64, z0: f64, base: i32, n: i32) {
    let slim = (q[2] - q[0]).min(q[3] - q[1]);
    let d = cl(slim * 0.37, 3.9, 14.0);
    let dials = ((d + 1.7) / FL).ceil() as i32;
    let (open, attic) = if n < 14 { (1, 0) } else if slim < 17.0 { (1, 1) } else if slim < 36.0 { (2, 1) } else { (3, 1) };
    let (a, b, c) = (n - attic - open - dials, n - attic - open, n - attic);
    let ring = block(q, 0.0);
    let ss = sides(&ring);
    for s in &ss { shaft(k, s, cw, [z0, k_z(a) - 0.3], base..a) }
    let y = k.ledge(&ss, "Stone", k_z(a) - 0.3, 0.0, &[[0.24, OUT + 0.14], [0.22, OUT + 0.30]]);
    for s in &ss { clocks(k, s, cw, [y, k_z(b) - 0.55], d) }
    // the balcony on its brackets
    let y = balcony(k, &ss, k_z(b) - 0.55, cl(slim * 0.055, 0.85, 1.45));
    for s in &ss { arcade(k, s, cw, [y, k_z(c) - 0.5], b..c) }
    let top = cornice(k, &ss, k_z(c) - 0.1, cl(slim * 0.045, 0.70, 1.20));
    k.area(&ring, c);
    k.roof(&ring, k_z(c), top - k_z(c) + 0.5, "Stone", "Stone", "Roof", true);
    // a storey set back, and the pyramid on it
    let set = cl(slim * 0.085, 0.95, 3.0);
    let r = grow(q, -set);
    let (ring, z) = (block(r, 0.0), k_z(c));
    let ss = sides(&ring);
    let e = z + if attic > 0 { FL } else { 1.9 };
    for s in &ss {
        if attic > 0 {
            let cols = small(s, 0.8);
            k.windows(s, &Grid { mat: "Stone", u: s.span(0.0), z: [z, e], cols: &cols, rows: &[[z + 1.35, z + 2.85]], win: &Win { panes: Panes::One, frame: "Frame", deep: 0.28, bar: 0.08, ..WIN }, ..GRID });
        } else { k.quad(s, "Stone", s.span(0.0), [z, e], 0.0) }
    }
    if attic > 0 { k.area(&ring, attic) }
    let e = k.ledge(&ss, "Stone", e - 0.05, 0.0, &[[0.18, 0.20], [0.20, 0.42]]);
    let half = (r[2] - r[0]).min(r[3] - r[1]) / 2.0;
    let run = half - cl(half * 0.17, 0.55, 2.8);
    // (no higher than a quarter of a low tower)
    let steep = cl(2.45 - slim * 0.02, 1.45, 1.95).min((k_z(n) * 0.22 / (run + 0.30)).max(0.85));
    pyramid(k, r, e, 0.30, run, steep, if slim > 34.0 { 3 } else { 2 }, 0.0);
}
/// The clocks high in a top that goes up in even steps, a gilded globe over all.
fn stepped(k: &mut Kit, q: [f64; 4], cw: f64, z0: f64, base: i32, n: i32) {
    let slim = (q[2] - q[0]).min(q[3] - q[1]);
    // how many steps, how far each stands back and how many floors it has: from the width
    let most = if slim < 14.0 { 2 } else { 3 };
    let set = cl(slim * 0.078, 0.95, 3.2);
    let high = ((slim * 0.20 / FL).round() as i32).clamp(1, 3);
    let try_it = |steps: i32, one: i32| {
        let clock = grow(q, -set * (steps as f64 + 0.35));
        let broad = (clock[2] - clock[0]).min(clock[3] - clock[1]);
        let d = (broad - 1.9).min(slim * 0.40).clamp(2.6, 12.0);
        let dials = ((d + 1.5) / FL).ceil() as i32;
        // (each step a little lower than the one under it)
        let each: Vec<i32> = (0..steps).map(|i| if one > 1 && i + 1 == steps { one - 1 } else { one }).collect();
        let main = n - dials - each.iter().sum::<i32>();
        (clock, broad, d, dials, each, main)
    };
    // (the shaft keeps half of the height: a low tower has fewer steps, and lower ones)
    let way = [(most, high), (most, (high - 1).max(1)), (most, 1), (2, 1), (1, 1)];
    let (steps, one) = way.into_iter().find(|w| try_it(w.0, w.1).5 * 2 >= n).unwrap_or((1, 1));
    let (clock, broad, d, dials, each, main) = try_it(steps, one);
    let ring = block(q, 0.0);
    let ss = sides(&ring);
    for s in &ss { shaft(k, s, cw, [z0, k_z(main)], base..main) }
    parapet(k, &ring, &ss, k_z(main), cl(slim * 0.05, 0.9, 1.5), slim);
    k.area(&ring, main);
    let mut f = main;
    for (i, e) in each.iter().enumerate() {
        let r = grow(q, -set * (i + 1) as f64);
        let ring = block(r, 0.0);
        let ss = sides(&ring);
        let c = cw * (1.0 - 0.13 * (i + 1) as f64);
        for s in &ss { shaft(k, s, c, [k_z(f), k_z(f + e)], f..f + e) }
        parapet(k, &ring, &ss, k_z(f + e), cl(slim * 0.045, 0.8, 1.4), slim);
        k.area(&ring, *e);
        f += e;
    }
    // the block with the clocks
    let ring = block(clock, 0.0);
    let ss = sides(&ring);
    let c = cl((broad - d) / 2.0 - 0.45, 0.45, cw * 0.8);
    for s in &ss { clocks(k, s, c, [k_z(f), k_z(n) - 0.1], d) }
    let top = cornice(k, &ss, k_z(n) - 0.1, 0.62);
    k.area(&ring, dials);
    k.roof(&ring, k_z(n), top - k_z(n) + 0.12, "Stone", "Stone", "Roof", true);
    // three steps of stone, and the globe
    let mut y = top + 0.1;
    let h = cl(broad * 0.085, 0.55, 1.6);
    let mut r = grow(clock, -broad * 0.10);
    for i in 0..3 {
        let p = block(r, 0.0);
        k.m.prism("Stone", &p, if i == 0 { k_z(n) } else { y }, y + h, Some("Stone"), None);
        y += h;
        r = grow(r, -broad * 0.085);
    }
    let c = [0.0, 0.0];
    let g = broad * 0.20;
    lathe(k, "Bronze", c, &[[g * 0.62, y], [g * 0.50, y + g * 0.25], [g * 0.40, y + g * 0.42]], 8);
    globe(k, c, y + g * 1.28, g);
}
/// A lower roof on a tower whose clocks stand in stone gables that rise through its eaves.
fn hipped(k: &mut Kit, q: [f64; 4], cw: f64, z0: f64, base: i32, n: i32) {
    let slim = (q[2] - q[0]).min(q[3] - q[1]);
    let d = cl(slim * 0.36, 3.6, 10.5);
    // the clock's middle is level with the eaves less a third of it
    let under = ((d * 0.95) / FL).ceil() as i32;
    let a = n - under.min(n - base - 2);
    let ring = block(q, 0.0);
    let ss = sides(&ring);
    for s in &ss { shaft(k, s, cw, [z0, k_z(a) - 0.3], base..a) }
    let y = k.ledge(&ss, "Stone", k_z(a) - 0.3, 0.0, &[[0.24, OUT + 0.14], [0.22, OUT + 0.30]]);
    let (top, half) = (k_z(n), d / 2.0 + cl(d * 0.17, 0.75, 1.6));
    let mid = top - d * 0.16;
    // the walls beside the gables, with the cornice stopped at them
    let out = 0.48;
    for s in &ss {
        let c = s.l / 2.0;
        attic(k, s, cw, [y, top - 0.1], a..n, [c - half, c + half]);
        corners(k, s, "Stone", cw, [y, top - 0.1], true);
        gable(k, s, c, half, [y, mid], d);
    }
    // (the cornice stops at the gables)
    let halves: Vec<Side> = ss.iter().flat_map(|s| [s.part(0.0, s.l / 2.0 - half - 0.1), s.part(s.l / 2.0 + half + 0.1, s.l)]).collect();
    let e = cornice(k, &halves, top - 0.1, out);
    k.area(&ring, n);
    k.m.poly("Roof", &ring.iter().map(|p| at(*p, top)).collect::<Vec<_>>());
    let h = slim / 2.0;
    pyramid(k, q, e, out - 0.12, h - cl(h * 0.20, 0.8, 3.4), 0.98, 1, half + 1.6);
}

// ------------------------------------------------------------------------------------------------------------ the shaft
/// The groups of windows between the strong corners of a wall.
fn groups(s: &Side, cw: f64) -> Vec<V2> {
    let l = s.l - 2.0 * cw;
    let n = round_even((l + 0.8) / PITCH).max(1.0);
    let one = l / n;
    let half = (one / 2.0 - 0.62).min(2.45).max(0.4);
    (0..n as usize).map(|i| { let c = cw + (i as f64 + 0.5) * one; [c - half, c + half] }).collect()
}
fn threes(s: &Side, cw: f64) -> Vec<V2> {
    let g = groups(s, cw);
    let w = g[0][1] - g[0][0];
    split(&g, if w > 3.7 { 3 } else if w > 2.2 { 2 } else { 1 }, 0.46)
}
/// small windows evenly along a wall
fn small(s: &Side, end: f64) -> Vec<V2> { if s.l < 2.0 * end + 1.6 { vec![] } else { spread(s.l, end, 2.6, 1.05) } }
/// The strong corners of a wall: broad piers of cut blocks, every other one standing out a little.
fn corners(k: &mut Kit, s: &Side, mat: &str, cw: f64, z: V2, both: bool) {
    for (u, left) in [([s.u0(OUT), cw], true), ([s.l - cw, s.u1(OUT)], false)] {
        k.pier(s, mat, u, [0.0, OUT], z, false);
        if k.m.near() && both && cw > 0.9 {
            let h = 1.2;
            let o = OUT + 0.11;
            let v = if left { [s.u0(o), cw - 0.22] } else { [s.l - cw + 0.22, s.u1(o)] };
            for i in 0..((z[1] - z[0]) / (2.0 * h)).floor() as i32 { let y = z[0] + h * 0.5 + 2.0 * h * i as f64; k.bx(s, mat, v, [OUT, o], [y, y + h], "kb") }
        }
    }
    if k.m.l == 2 { k.cheeks(s, mat, [cw, s.l - cw], [0.0, OUT], z) }
}
/// Floors of windows by threes, with a flat pier between two groups and a panel under each window.
fn shaft(k: &mut Kit, s: &Side, cw: f64, z: V2, f: Range<i32>) {
    let (cols, g) = (threes(s, cw), groups(s, cw));
    let win = Win { panes: Panes::Sash(1, 1), frame: "Frame", deep: 0.36, bar: 0.085, ..WIN };
    let rows = k.rows(f.start, f.end, 0.92, 2.95);
    k.windows(s, &Grid { u: s.span(0.0), z, cols: &cols, rows: &rows, win: &win, ..GRID });
    let mat = if k.m.l == 2 { "WallF" } else { "Wall" };
    corners(k, s, mat, cw, z, true);
    for c in g.windows(2) { let (a, b) = (c[0][1] + 0.16, c[1][0] - 0.16); if b - a > 0.3 { k.pier(s, mat, [a, b], [0.0, 0.24], z, false) } }
    if k.m.l == 2 { return }
    // one sill of stone under every three windows
    if k.m.near() { for r in &rows { for c in &g { k.bx(s, "Stone", [c[0] - 0.10, c[1] + 0.10], [0.0, 0.10], [r[0] - 0.20, r[0]], "bk") } } } else { for r in &rows { for c in &g { k.quad(s, "Stone", *c, [r[0] - 0.22, r[0]], 0.04) } } }
}

// ------------------------------------------------------------------------------------------------------------ clocks
/// A stretch of wall with a clock in the middle of it, in a square stone frame, and windows beside it where there is room.
fn clocks(k: &mut Kit, s: &Side, cw: f64, z: V2, d: f64) {
    let (c, mid) = (s.l / 2.0, (z[0] + z[1]) / 2.0);
    let half = (d / 2.0 + cl(d * 0.085, 0.32, 0.9)).min((z[1] - z[0]) / 2.0 - 0.12);
    let room = c - half - cw;
    // windows beside the frame, in the rhythm of the wall below
    let cols: Vec<V2> = if room > 1.9 { threes(s, cw).into_iter().filter(|w| w[1] < c - half - 0.45 || w[0] > c + half + 0.45).collect() } else { vec![] };
    let mut rows = vec![];
    let mut y = z[0] + 0.8;
    while y + 2.0 < z[1] - 0.6 { rows.push([y, y + 2.0]); y += FL }
    if cols.is_empty() { k.quad(s, "Stone", s.span(0.0), z, 0.0) }
    else {
        // (two walls, one each side: between them stands the frame)
        for (u, left) in [([s.u0(0.0), c - half], true), ([c + half, s.u1(0.0)], false)] {
            let own: Vec<V2> = cols.iter().filter(|w| (w[0] < c) == left).copied().collect();
            k.windows(s, &Grid { mat: "Stone", u, z, cols: &own, rows: &rows, win: &Win { panes: Panes::Sash(1, 1), frame: "Frame", deep: 0.34, bar: 0.085, ..WIN }, ..GRID });
        }
        k.quad(s, "Stone", [c - half, c + half], z, 0.0);
    }
    corners(k, s, "Stone", cw, z, true);
    frame(k, s, [c, mid], half, d, 0.0);
    dial(k, s, [c, mid], d, 0.12);
}
/// The square round a clock: a panel of darker stone in a moulded border.
fn frame(k: &mut Kit, s: &Side, c: V2, half: f64, d: f64, w: f64) {
    let t = cl(half - d / 2.0, 0.30, 0.8) * 0.8;
    let (u, z) = ([c[0] - half, c[0] + half], [c[1] - half, c[1] + half]);
    k.quad(s, "Panel", u, z, w + 0.05);
    let o = OUT + 0.10;
    for x in [[u[0], u[0] + t], [u[1] - t, u[1]]] { k.bx(s, "Stone", x, [w, w + o], z, "kb") }
    for y in [[z[0], z[0] + t], [z[1] - t, z[1]]] { k.bx(s, "Stone", [u[0] + t, u[1] - t], [w, w + o], y, "klr") }
    // a boss in each corner, between the square and the round
    if k.m.near() { let e = half - t - d * 0.075; for (x, y) in [(-e, -e), (e, -e), (e, e), (-e, e)] { let r = d * 0.05; k.bx(s, "Rim", [c[0] + x - r, c[0] + x + r], [w + 0.05, w + 0.16], [c[1] + y - r, c[1] + y + r], "k") } }
}
/// A clock: its white face, twelve marks and two hands, in a rim of bronze.
fn dial(k: &mut Kit, s: &Side, c: V2, d: f64, w: f64) {
    let n = k.m.pick(36, 20, 12);
    let (r, t) = (d / 2.0, k.m.pick(0.36, 0.34, 0.30));
    let inner = r * k.m.pick(0.89, 0.89, 0.88);
    let p = |a: f64, r: f64, o: f64| s.at(c[0] + r * a.cos(), o, c[1] + r * a.sin());
    let a = |i: usize| TAU * i as f64 / n as f64;
    for i in 0..n {
        let (x, y) = (a(i), a(i + 1));
        k.m.quad("Rim", p(x, r, w), p(y, r, w), p(y, r, w + t), p(x, r, w + t));
        k.m.quad("Rim", p(x, r, w + t), p(y, r, w + t), p(y, inner, w + t), p(x, inner, w + t));
        if k.m.near() { k.m.quad("Rim", p(y, inner, w + t - 0.16), p(x, inner, w + t - 0.16), p(x, inner, w + t), p(y, inner, w + t)) }
    }
    let f = w + t - k.m.pick(0.16, 0.05, 0.02);
    let face: Vec<V3> = (0..n).map(|i| p(a(i), inner + 0.01, f)).collect();
    k.m.poly("Dial", &face);
    // a bar on the face from one radius to another
    let bar = |k: &mut Kit, a: f64, r0: f64, r1: f64, half: f64, o: f64| {
        let (cs, sn) = (a.cos(), a.sin());
        let v = |r: f64, h: f64| s.at(c[0] + r * cs - h * sn, o, c[1] + r * sn + h * cs);
        k.m.quad("Hand", v(r0, -half), v(r1, -half), v(r1, half), v(r0, half));
    };
    let far = k.m.pick(1.0, 1.25, 1.6);
    for i in 0..12 { let four = i % 3 == 0; if k.m.l == 2 && !four { continue } bar(k, TAU * i as f64 / 12.0, inner * if four { 0.74 } else { 0.80 }, inner * 0.94, d * if four { 0.024 } else { 0.014 } * far, f + 0.012) }
    // ten past ten
    bar(k, FRAC_PI_2 + TAU * 0.147, -inner * 0.12, inner * 0.54, d * 0.026 * far, f + 0.03);
    bar(k, FRAC_PI_2 - TAU * 0.17, -inner * 0.16, inner * 0.80, d * 0.018 * far, f + 0.05);
    if k.m.near() { let hub: Vec<V3> = (0..10).map(|i| p(TAU * i as f64 / 10.0, d * 0.04, f + 0.07)).collect(); k.m.poly("Hand", &hub) }
}

// ------------------------------------------------------------------------------------------------------------ the top
/// A deep balcony right round, on brackets, with a parapet of stone panels. Returns the height of its floor.
fn balcony(k: &mut Kit, ss: &[Side], z: f64, out: f64) -> f64 {
    let o = OUT + out;
    let y = z + 0.34;
    if k.m.mid() { for s in ss {
        let n = (s.l / k.m.pick(1.7, 3.0, 3.0)).round().max(2.0) as usize;
        let at: Vec<f64> = (0..=n).map(|i| 0.1 + (s.l - 0.2) * i as f64 / n as f64).collect();
        k.row(s, "Stone", &at, 0.0, z - 0.75, [0.42, 0.80, o * 0.82]);
    } }
    for s in ss {
        k.quad(s, "Stone", s.span(o), [z, y], o);
        k.strip(s, "Stone", None, 0.0, o, z, false);
        k.strip(s, "Stone", None, 0.0, o, y, true);
        // the parapet, both its faces
        let h = 1.05;
        k.quad(s, "Stone", s.span(o - 0.06), [y, y + h], o - 0.06);
        let (a, w) = (s.span(o - 0.34), o - 0.34);
        k.m.quad("Stone", s.at(a[1], w, y), s.at(a[0], w, y), s.at(a[0], w, y + h), s.at(a[1], w, y + h));
        k.strip(s, "Stone", None, o - 0.34, o - 0.06, y + h, true);
        if k.m.near() {
            let u = s.span(o);
            let n = ((u[1] - u[0]) / 1.9).round().max(1.0) as usize;
            for i in 0..=n { let x = u[0] + (u[1] - u[0]) * i as f64 / n as f64; k.bx(s, "Stone", [(x - 0.17).max(u[0]), (x + 0.17).min(u[1])], [o - 0.06, o + 0.06], [y, y + h + 0.12], "kb") }
            for i in 0..n { let x = u[0] + (u[1] - u[0]) * (i as f64 + 0.5) / n as f64; let q = (u[1] - u[0]) / n as f64 / 2.0 - 0.34; if q > 0.2 { k.quad(s, "Panel", [x - q, x + q], [y + 0.22, y + h - 0.20], o - 0.05) } }
        }
    }
    y
}
/// The open arcade: strong corners, and between them round arches on columns with the wall far behind.
fn arcade(k: &mut Kit, s: &Side, cw: f64, z: V2, f: Range<i32>) {
    let l = s.l - 2.0 * cw;
    let tall = z[1] - z[0];
    let n = round_even(l / cl(tall * 0.55, 2.4, 4.4)).max(1.0);
    let n = if n > 2.0 && n as i32 % 2 == 0 { n + 1.0 } else { n };
    let one = l / n;
    let gap = (one * 0.135).clamp(0.24, 0.5);
    let holes: Vec<Hole> = (0..n as usize).map(|i| { let u = [cw + one * i as f64 + gap, cw + one * (i + 1) as f64 - gap]; Hole { u, z: [z[0] + 0.02, z[1] - 0.55], arch: (u[1] - u[0]) / 2.0 } }).collect();
    let win = Win { panes: Panes::Leaves(2), frame: "Frame", bar: 0.10, over: Over::Ring("Stone", 0.24), ..WIN };
    let deep = 1.10f64.min(cw * 0.8);
    let rows: Vec<V2> = f.map(|i| [k_z(i) + 0.9, k_z(i) + 3.0]).collect();
    k.tall(s, &Tall { mat: "Stone", back: "Panel", u: s.span(0.0), z, w: 0.0, deep, low: 0.0, win: &win }, &holes, &rows);
    corners(k, s, "Stone", cw, z, true);
    if !k.m.mid() { return }
    let spring = z[1] - 0.55 - (holes[0].u[1] - holes[0].u[0]) / 2.0;
    for i in 1..n as usize { let u = cw + one * i as f64; k.post("Stone", s.p(u, 0.06), (gap * 0.86).min(0.40), [z[0], spring + 0.1]) }
}
/// Blocks under a cornice that stands out. Returns its top.
fn cornice(k: &mut Kit, ss: &[Side], z: f64, out: f64) -> f64 {
    let y = k.ledge(ss, "Stone", z - 0.40, 0.0, &[[0.22, OUT + 0.08], [0.18, OUT + 0.18]]);
    for s in ss { k.quad(s, "Stone", s.span(0.1), [y - 0.05, y + 0.40], 0.1) }
    if k.m.mid() { for s in ss.iter().filter(|s| s.l > 1.6) {
        let (a, b) = (s.u0(OUT + 0.1) + 0.2, s.u1(OUT + 0.1) - 0.2);
        let n = ((b - a) / k.m.pick(1.05, 2.1, 1.0)).round().max(1.0) as usize;
        let at: Vec<f64> = (0..=n).map(|i| a + i as f64 * (b - a) / n as f64).collect();
        k.row(s, "Stone", &at, 0.1, y, [0.36, 0.36, OUT + out - 0.28]);
    } }
    k.ledge(ss, "Stone", y + 0.36, 0.0, &[[0.18, OUT + out - 0.10], [0.24, OUT + out], [0.12, OUT + out + 0.06]])
}
/// The edge of a step: a course, a solid parapet, and low blocks at its corners and in the middle.
fn parapet(k: &mut Kit, ring: &[V2], ss: &[Side], z: f64, h: f64, slim: f64) {
    let y = k.ledge(ss, "Stone", z - 0.30, 0.0, &[[0.20, OUT + 0.10], [0.24, OUT + 0.24]]);
    k.m.poly_uv("Roof", &ring.iter().map(|p| at(*p, z)).collect::<Vec<_>>(), ring, [0.0; 2]);
    let e = cl(slim * 0.05, 0.6, 1.5);
    for s in ss {
        k.quad(s, "Stone", s.span(OUT * 0.5), [y, y + h], OUT * 0.5);
        let (a, w) = (s.span(-0.3), -0.3);
        k.m.quad("Stone", s.at(a[1], w, z), s.at(a[0], w, z), s.at(a[0], w, y + h), s.at(a[1], w, y + h));
        k.strip(s, "Stone", None, -0.3, OUT * 0.5, y + h, true);
        if !k.m.mid() { continue }
        let o = OUT + 0.06;
        for u in [[s.u0(o), e], [s.l - e, s.u1(o)], [s.l / 2.0 - e * 1.6, s.l / 2.0 + e * 1.6]] { k.bx(s, "Stone", u, [-0.36, o], [y, y + h * 1.42], "b") }
    }
}
/// The steep roof: its slopes with seams and small dormers in `rows` rows, a ridge on a long one, and the cupola in the middle.
fn pyramid(k: &mut Kit, r: [f64; 4], z: f64, over: f64, run: f64, steep: f64, rows: i32, clear: f64) {
    let high = (run + over) * steep;
    let half = (r[2] - r[0]).min(r[3] - r[1]) / 2.0;
    let b = k.hip(r, z, over, run, high, "Copper", "Copper", 1.05);
    if k.m.near() { let (a, c) = (block(grow(r, over), 0.0), block(b, 0.0)); for j in 0..4 { k.beam(at(a[j], z), at(c[j], z + high), 0.26, "Copper") } }
    if k.m.mid() { for s in sides(&block(grow(r, over), 0.0)) {
        for i in 0..rows {
            let from = (run + over) * if rows > 2 { [0.08, 0.34, 0.60][i as usize] } else { [0.10, 0.46][i as usize] };
            let l = s.l - 2.0 * from - 2.4;
            let size = cl(half * 0.075, 0.42, 1.25) * [1.0, 0.8, 0.65][i as usize];
            if l < 2.6 * size { continue }
            let n = round_even(l / (size * 5.2)).max(1.0);
            for j in 0..n as usize { let u = (j as f64 + 0.5 - n / 2.0) * l / n; if clear > 0.0 && u.abs() < clear + size { continue } k.dormer(&s, s.l / 2.0 + u, z, steep, from, size, size * 1.9, "Copper", "Copper") }
        }
    } }
    let y = z + high;
    k.m.poly("Copper", &block(b, 0.0).iter().map(|p| at(*p, y)).collect::<Vec<_>>());
    let lamp = (b[2] - b[0]).min(b[3] - b[1]) / 2.0;
    // a low kerb round the flat top
    let e = grow(b, 0.12);
    k.m.prism("Copper", &block(e, 0.0), y - 0.1, y + 0.28, Some("Copper"), None);
    cupola(k, [(b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0], y + 0.26, lamp * 0.94);
}
/// A small gilded temple: columns in a ring round a lamp, a dome, a spike with a ball.
fn cupola(k: &mut Kit, c: V2, z: f64, r: f64) {
    let y = z + r * 0.35;
    k.m.prism("Copper", &ngon(c[0], c[1], r * 1.02, 8, 0.5), z, y, Some("Copper"), None);
    let h = r * 2.0;
    if k.m.mid() {
        k.m.prism("Lamp", &ngon(c[0], c[1], r * 0.60, 8, 0.5), y, y + h, None, None);
        for p in ngon(c[0], c[1], r * 0.82, 8, 0.5) { let w = r * 0.12; k.m.bx("Gilt", p[0] - w, p[1] - w, y, p[0] + w, p[1] + w, y + h, "tb") }
    } else { k.m.prism("Gilt", &ngon(c[0], c[1], r * 0.8, 6, 0.5), y, y + h, None, None) }
    let y = y + h;
    let n = k.m.pick(16, 8, 6);
    lathe(k, "Gilt", c, &[[r * 0.86, y], [r * 1.02, y + r * 0.06], [r * 1.02, y + r * 0.24], [r * 0.90, y + r * 0.26], [r * 0.80, y + r * 0.62], [r * 0.52, y + r * 0.98], [r * 0.16, y + r * 1.18], [r * 0.10, y + r * 1.55], [0.03, y + r * 2.9]], n);
}
/// Rings of `n` corners one over another: [radius, height].
fn lathe(k: &mut Kit, mat: &str, c: V2, prof: &[V2], n: usize) {
    // (from afar every other ring)
    let own: Vec<V2> = if k.m.l == 2 { prof.iter().enumerate().filter(|(i, _)| i % 2 == 0 || i + 1 == prof.len()).map(|p| *p.1).collect() } else { prof.to_vec() };
    for p in own.windows(2) { k.m.loft(mat, &ngon(c[0], c[1], p[0][0], n, 0.5), &ngon(c[0], c[1], p[1][0], n, 0.5), p[0][1], p[1][1]) }
}
fn globe(k: &mut Kit, c: V2, z: f64, r: f64) {
    let (n, m) = (k.m.pick(20, 12, 8), k.m.pick(10, 6, 4));
    let p: Vec<V2> = (0..=m).map(|i| { let a = -FRAC_PI_2 + std::f64::consts::PI * i as f64 / m as f64; [(r * a.cos()).max(0.02), z + r * a.sin()] }).collect();
    for q in p.windows(2) { k.m.loft("Gilt", &ngon(c[0], c[1], q[0][0], n, 0.5), &ngon(c[0], c[1], q[1][0], n, 0.5), q[0][1], q[1][1]) }
    // its two bands
    if k.m.near() { for t in [-0.32, 0.32f64] { let e = (1.0 - t * t).sqrt() * r * 1.035; k.m.prism("Bronze", &ngon(c[0], c[1], e, n, 0.5), z + t * r - 0.08, z + t * r + 0.08, None, None) } }
    lathe(k, "Gilt", c, &[[0.10, z + r * 0.98], [0.07, z + r * 1.25], [0.02, z + r * 1.9]], 6);
}
/// The floors beside a clock gable, in stone.
fn attic(k: &mut Kit, s: &Side, cw: f64, z: V2, f: Range<i32>, gap: V2) {
    let cols: Vec<V2> = threes(s, cw).into_iter().filter(|w| w[1] < gap[0] - 0.3 || w[0] > gap[1] + 0.3).collect();
    let rows = k.rows(f.start, f.end, 0.92, 2.95);
    for (u, left) in [([s.u0(0.0), gap[0] + 0.02], true), ([gap[1] - 0.02, s.u1(0.0)], false)] {
        let own: Vec<V2> = cols.iter().filter(|w| (w[0] < gap[0]) == left).copied().collect();
        k.windows(s, &Grid { mat: "Stone", u, z, cols: &own, rows: &rows, win: &Win { panes: Panes::Sash(1, 1), frame: "Frame", deep: 0.36, bar: 0.085, ..WIN }, ..GRID });
    }
}
/// The stone gable a clock stands in: broad piers, a round head over the clock, a flat cap.
fn gable(k: &mut Kit, s: &Side, c: f64, half: f64, z: V2, d: f64) {
    let (y0, mid) = (z[0], z[1]);
    let (w, back) = (OUT + 0.72, -(d * 0.5));
    let n = k.m.pick(14, 8, 6);
    // its outline from the right foot over the round head to the left one
    let spring = mid + d * 0.10;
    let mut p: Vec<V2> = vec![[c + half, y0], [c + half, spring]];
    let r = half * 0.93;
    p.extend((0..=n).map(|i| { let a = std::f64::consts::PI * i as f64 / n as f64; [c + r * a.cos(), spring + r * a.sin()] }));
    p.extend([[c - half, spring], [c - half, y0]]);
    let front: Vec<V3> = p.iter().map(|p| s.at(p[0], w, p[1])).collect();
    k.m.poly("Stone", &front);
    // (a slab of stone, and a round copper roof behind it that runs into the great one)
    let slab = -0.45;
    k.m.poly("Stone", &p.iter().rev().map(|p| s.at(p[0], slab, p[1])).collect::<Vec<_>>());
    for e in p.windows(2) { k.m.quad("Stone", s.at(e[0][0], w, e[0][1]), s.at(e[0][0], slab, e[0][1]), s.at(e[1][0], slab, e[1][1]), s.at(e[1][0], w, e[1][1])) }
    let low = |p: &V2| [c + (p[0] - c) * 0.90, y0.max(spring - half) + (p[1] - y0.max(spring - half)) * 0.90];
    for e in p[1..p.len() - 1].windows(2) { let (a, b) = (low(&e[0]), low(&e[1])); k.m.quad("Copper", s.at(a[0], slab, a[1]), s.at(a[0], back, a[1]), s.at(b[0], back, b[1]), s.at(b[0], slab, b[1])) }
    // a moulding over the head, and shoulders
    let (i, o) = (r * 0.995, r + cl(d * 0.05, 0.22, 0.5));
    for j in 0..n {
        let (a, b) = (std::f64::consts::PI * j as f64 / n as f64, std::f64::consts::PI * (j + 1) as f64 / n as f64);
        let v = |a: f64, r: f64, w: f64| s.at(c + r * a.cos(), w, spring + r * a.sin());
        let f = w + 0.30;
        k.m.quad("Stone", v(a, i, f), v(a, o, f), v(b, o, f), v(b, i, f));
        k.m.quad("Stone", v(a, o, f), v(a, o, -0.5), v(b, o, -0.5), v(b, o, f));
        if k.m.mid() { k.m.quad("Stone", v(a, i, -0.5), v(b, i, -0.5), v(b, o, -0.5), v(a, o, -0.5)) }
        if k.m.mid() { k.m.quad("Stone", v(b, i, w - 0.02), v(a, i, w - 0.02), v(a, i, f), v(b, i, f)) }
    }
    let t = cl(half * 0.16, 0.4, 1.1);
    for x in [[c - half - 0.12, c - half + t], [c + half - t, c + half + 0.12]] { k.bx(s, "Stone", x, [-0.5, w + 0.18], [spring - 0.55, spring + 0.05], ""); if k.m.mid() { k.bx(s, "Stone", [x[0] + 0.10, x[1] - 0.10], [w, w + 0.14], [y0, spring - 0.55], "ktb") } }
    dial(k, s, [c, mid + d * 0.06], d, w);
    // a balcony under the clock
    let y = mid + d * 0.06 - d * 0.62;
    if y > y0 + 0.6 && k.m.mid() { k.bx(s, "Stone", [c - half * 0.8, c + half * 0.8], [w, w + 0.7], [y, y + 0.3], ""); k.row(s, "Stone", &[c - half * 0.6, c, c + half * 0.6], w, y - 0.6, [0.4, 0.6, 0.5]) }
}

// ------------------------------------------------------------------------------------------------------------ the street
/// The stone base: one tall arch under each group of windows. 1: a lobby behind them; 2: shops in them; 3: square openings behind
/// a row of great columns. Returns where the wall over it starts.
fn foot(k: &mut Kit, ss: &[Side], cw: f64, ground: u8, base: i32) -> f64 {
    let two = if base > 1 { k_z(2) + if base > 3 { FL * 0.55 } else { 0.0 } } else { k_z(1) };
    let top = k_z(base);
    let low = GH - 0.8;
    for s in ss {
        let g = groups(s, cw);
        let wide = ((g[0][1] - g[0][0]) * if ground == 3 { 1.0 } else { 0.94 }).min(4.6);
        let cols: Vec<V2> = g.iter().map(|c| { let m = (c[0] + c[1]) / 2.0; [m - wide / 2.0, m + wide / 2.0] }).collect();
        let (u, street) = (s.span(0.0), s.street());
        let mid = if s.main() { cols.len() / 2 } else { usize::MAX };
        let head = two - 0.75;
        let shops = street && ground == 2;
        let arch = if ground == 3 { 0.0 } else { (wide / 2.0).min((head - 2.5) * 0.6) };
        let holes: Vec<Hole> = cols.iter().map(|c| Hole { u: *c, z: [if street { 0.0 } else { 1.0 }, head], arch }).collect();
        let deep = if ground == 3 && street { 1.15 } else { 0.80 };
        let win = Win { panes: Panes::Leaves(3), frame: "Bronze", bar: 0.10, sill: if street { "" } else { "Stone" }, over: if ground == 3 { Over::None } else { Over::Ring("Stone", 0.42) }, ..WIN };
        let rows = if base > 1 { vec![[if street { 0.45 } else { 1.0 }, low], [GH + 0.2, head]] } else { vec![[if street { 0.45 } else { 1.0 }, head]] };
        k.tall(s, &Tall { mat: "Base", back: "Bronze", u, z: [0.0, two], w: 0.0, deep, low: if shops { low } else { 0.0 }, win: &win }, &holes, &rows);
        if shops && !k.m.mid() { for h in &holes { k.quad(s, "Shop", h.u, [0.0, low - 0.4], -0.35) } }
        for (i, h) in holes.iter().enumerate().filter(|_| street) {
            if i == mid {
                if shops { k.cheeks(s, "Base", h.u, [-deep, 0.0], [0.0, low]); k.quad(s, "Bronze", h.u, [0.0, low], -deep) }
                k.doorway(s, h.mid(), 1.5f64.min(wide / 2.0 - 0.05), -deep, 4.1, 0.34, "Bronze");
                if k.m.near() { k.lamps(s, &[h.u[0] - 0.42, h.u[1] + 0.42], 0.0, 2.7) }
            } else if shops { k.shop(s, &hole(h.u, 0.0, low), 0.0, "Base", &Shop { frame: "Bronze", foot: "Foot", awning: "Awning", deep: deep - 0.12, pane: 1.5, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
        }
        corners(k, s, "Base", cw, [0.95, two], true);
        // the great columns, two to an opening's ends
        if ground == 3 && street {
            let r = cl(wide * 0.10, 0.28, 0.48);
            for h in &holes { for x in [h.u[0] + r * 1.4, h.u[1] - r * 1.4] { k.post("Stone", s.p(x, -r * 1.1), r, [0.0, head]) } }
        }
        // a plinth
        let o = OUT + 0.10;
        if k.m.mid() { let mut x = s.u0(o); for h in holes.iter().filter(|_| street).map(|h| h.u).chain([[s.u1(o), 0.0]]) { k.bx(s, "Foot", [x, h[0]], [0.0, if x < 0.5 || h[1] == 0.0 { o } else { 0.10 }], [0.0, 0.95], "kb"); x = h[1] } }
    }
    let mut z = k.ledge(ss, "Stone", two - 0.12, 0.0, &[[0.20, OUT + 0.08], [0.18, OUT + 0.20]]);
    if base > 2 {
        // the floors over the arches, in the same stone
        for s in ss {
            let cols = threes(s, cw);
            let rows: Vec<V2> = k.rows(2, base, 0.92, 2.95).into_iter().map(|r| [r[0].max(z + 0.35), r[1]]).filter(|r| r[1] - r[0] > 1.1).collect();
            k.windows(s, &Grid { mat: "Base", u: s.span(0.0), z: [z, top], cols: &cols, rows: &rows, win: &Win { panes: Panes::Sash(1, 1), frame: "Bronze", deep: 0.40, bar: 0.085, sill: "Stone", ..WIN }, ..GRID });
            corners(k, s, "Base", cw, [z, top], true);
        }
        z = cornice(k, ss, top, 0.45);
    }
    z
}
