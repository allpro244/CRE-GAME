//! GEORGIAN HOTEL, after the grand hotels of the East Forties, 1926: red brick dressed in crisp white stone (quoins, splayed
//! lintels with keystones, courses, small-paned sashes) over an arcade of limestone. Shapes: a white balustrade all round; top
//! floors set back behind it; a steep slate roof with dormers, a railed deck and end chimneys.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 4.9;
const FL: f64 = 3.4;
/// a window from the floor: its sill and its head
const SILL: f64 = 0.58;
const HEAD: f64 = 2.76;
const WIDE: f64 = 1.36;
const PITCH: f64 = 2.95;
/// how far the stone base stands out, and how far the long plain parts of a front stand back between its quoined ends
const OUT: f64 = 0.14;
const BACK: f64 = 0.34;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.45, lot.d / 2.0 - 0.45, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    // the floors over the main cornice: set back, or inside the roof
    let up = match lot.shape { 2 => (n as f64 * 0.24).round().clamp(1.0, 6.0) as i32, 3 => if n >= 24 { 3 } else if n >= 9 { 2 } else { 1 }, _ => 0 };
    let main = n - up;
    let base = if main >= 26 { 4 } else if main >= 14 { 3 } else if main >= 5 { 2 } else { 1 };
    k.foot(base);
    let ring = block([-hw, -hd, hw, hd], 0.0);
    let ss = sides(&ring);

    let sash = Win { panes: Panes::Sash(3, 2), deep: 0.18, bar: 0.10, sill: "Stone", over: Over::Splay("Stone", 0.32), ..WIN };
    for s in &ss { ground(&mut k, s, lot.ground, &sash) }
    let mut z = k.steps(&ss, "Stone", GH, 0.0, &[[0.24, OUT + 0.10], [0.12, OUT + 0.24]]);
    if base > 1 {
        let low = Win { over: Over::Key("Stone", 0.24), ..sash };
        let rows = k.rows(1, base, SILL, HEAD);
        let end = k.z(base);
        for s in &ss { k.grid(s, &Grid { mat: "Base", u: s.span(OUT), z: [z, end], w: OUT, cols: &cols(s), rows: &rows, win: if s.street() { &low } else { &REAR }, ..GRID }) }
        z = k.steps(&ss, "Stone", end, 0.0, &[[0.18, OUT + 0.10], [0.14, OUT + 0.34], [0.10, OUT + 0.42]]);
    }
    // the brick shaft, with a course of stone every seven floors or so, and over it a floor or two between white pilasters
    let rich = if up > 0 && lot.shape == 2 { 0 } else { attic(main - base) };
    let (shaft, roof) = (main - rich, k.z(main));
    let q = ((shaft - base) as f64 / 7.0).round().max(1.0) as i32;
    for i in 0..q {
        let (a, b) = (base + (shaft - base) * i / q, base + (shaft - base) * (i + 1) / q);
        let (end, first) = (k.z(b), k.z(base) + HEAD + 0.30);
        for s in &ss { brick(&mut k, s, [z, end], a..b, &sash); if i == 0 && shaft - base > 2 { gables(&mut k, s, first) } }
        if b < main { z = k.steps(&ss, "Stone", end, 0.0, &[[0.22, 0.15], [0.10, 0.26]]) }
    }
    if rich > 0 { for s in &ss { order(&mut k, s, [z, roof], shaft..main, &sash) } }
    let top = cornice(&mut k, &ss, roof - 0.42, 1.0);
    k.roof(&ring, roof, top - roof - 0.13, "Wall", "Stone", "Roof", up > 0);
    k.area(&ring, main);
    if lot.shape == 3 { slate(&mut k, [-hw + 0.15, -hd + 0.15, hw - 0.15, hd - 0.15], top, up); return k.info }
    crown(&mut k, &ss, top, up == 0);
    if up > 0 {
        let i = (slim * 0.11).clamp(1.3, 2.8);
        let r = block([-hw + i, -hd + i, hw - i, hd - i], 0.0);
        let ss = sides(&r);
        let end = k.z(n);
        let low = n - if up > 4 { 2 } else { 1 };
        let mut z = roof;
        if low > main { let y = k.z(low); for s in &ss { brick(&mut k, s, [z, y], main..low, &sash) } z = k.steps(&ss, "Stone", y, 0.0, &[[0.22, 0.15], [0.10, 0.26]]) }
        for s in &ss { order(&mut k, s, [z, end], low..n, &sash) }
        let top = cornice(&mut k, &ss, end - 0.42, 0.7);
        k.roof(&r, end, top - end - 0.13, "Wall", "Stone", "Roof", false);
        crown(&mut k, &ss, top, false);
        k.area(&r, up);
    }
    k.info
}
const REAR: Win = Win { sill: "Stone", ..WIN };
/// how many of the topmost floors stand between pilasters
fn attic(floors: i32) -> i32 { if floors >= 20 { 3 } else if floors >= 6 { 2 } else if floors >= 3 { 1 } else { 0 } }

/// The windows of a front: an odd number on the main one, so that the door stands in its middle.
fn cols(s: &Side) -> Vec<V2> {
    if !s.street() { return spread(s.l, 0.9, PITCH * 1.62, 1.25) }
    let end = if s.l > 9.0 { 0.75 } else { 0.4 };
    let n = (s.l - 2.0 * end) / PITCH;
    let n = if s.main() { 2.0 * ((n - 1.0) / 2.0).round().max(0.0) + 1.0 } else { n.round().max(1.0) };
    spread(s.l, end, (s.l - 2.0 * end) / n, WIDE)
}
/// The stretches of a front, as its windows from .. to: its ends stand forward, and on a long one its middle too; between them it
/// stands back (true).
fn parts(s: &Side, n: usize) -> Vec<(Range<usize>, bool)> {
    if !s.street() || n < 7 { return vec![(0..n, false)] }
    let e = if n >= 20 { 3 } else { 2 };
    let q = if n < 13 { 1 } else { 2 * (n - 2 * e).div_ceil(28) };
    let m = if (n - 2 * e) % 2 == 1 { 3 } else if n >= 20 { 4 } else { 2 };
    let plain = n - 2 * e - m * (q - 1);
    let mut v = vec![(0..e, false)];
    let mut at = e;
    for i in 0..q {
        let to = at + plain * (i + 1) / q - plain * i / q;
        v.push((at..to, true));
        at = if i + 1 < q { to + m } else { n };
        v.push((to..at, false));
    }
    v
}
/// where a stretch of a front begins: halfway between two windows
fn edge(s: &Side, c: &[V2], i: usize) -> f64 { if i == 0 { 0.0 } else if i == c.len() { s.l } else { (c[i - 1][1] + c[i][0]) / 2.0 } }

/// A stretch of windows. High up on a large building nobody sees the sides of their stones: there the sill, the lintel and its
/// keystone are flat.
fn windows(k: &mut Kit, s: &Side, g: &Grid) {
    if !k.m.near() || k.lean == 0 || g.z[0] < 14.0 { k.grid(s, g); return }
    let (win, w) = (g.win, g.w);
    k.grid(s, &Grid { win: &Win { sill: "", over: Over::None, ..*win }, ..*g });
    for ([a, b], [lo, hi]) in g.cols.iter().flat_map(|c| g.rows.iter().map(|r| (*c, *r))) {
        let sill = [a - 0.08, b + 0.08];
        k.quad(s, "Stone", sill, [lo - 0.13, lo + 0.01], w + 0.07);
        k.strip(s, "Stone", Some(sill), w - win.deep, w + 0.07, lo + 0.01, true);
        if let Over::Splay(mat, t) = win.over {
            let (m, o) = ((a + b) / 2.0, w + 0.025);
            k.m.poly(mat, &[s.at(a, o, hi), s.at(b, o, hi), s.at(b + t * 0.55, o, hi + t), s.at(a - t * 0.55, o, hi + t)]);
            k.quad(s, mat, [m - 0.11, m + 0.11], [hi - 0.02, hi + t + 0.06], w + 0.07);
        }
    }
}
/// Some floors of a front in brick, with stones up the edges of what stands forward.
fn brick(k: &mut Kit, s: &Side, z: V2, floors: Range<i32>, win: &Win) {
    let c = cols(s);
    let rows = k.rows(floors.start, floors.end, SILL, HEAD);
    let win = if s.street() { win } else { &REAR };
    for (p, back) in parts(s, c.len()) {
        let w = if back && k.m.mid() { -BACK } else { 0.0 };
        let u = [edge(s, &c, p.start), edge(s, &c, p.end)];
        windows(k, s, &Grid { u, z, w, cols: &c[p], rows: &rows, win, ..GRID });
        if w < 0.0 {
            // the edges of what stands forward of it, and the ledges over and under it
            let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
            k.m.quad("Wall", q(u[0], 0.0, z[0]), q(u[0], w, z[0]), q(u[0], w, z[1]), q(u[0], 0.0, z[1]));
            k.m.quad("Wall", q(u[1], w, z[0]), q(u[1], 0.0, z[0]), q(u[1], 0.0, z[1]), q(u[1], w, z[1]));
            k.strip(s, "Stone", Some(u), w, 0.0, z[0], true);
            k.strip(s, "Stone", Some(u), w, 0.0, z[1], false);
        }
        if !back && s.street() { quoins(k, s, u, z) }
    }
}
/// The topmost floors: white pilasters between the windows of a street, the last of them round-headed.
fn order(k: &mut Kit, s: &Side, z: V2, floors: Range<i32>, win: &Win) {
    let c = cols(s);
    let u = [0.0, s.l];
    let (rows, last) = (k.rows(floors.start, floors.end, SILL, HEAD), k.z(floors.end - 1));
    if !s.street() { windows(k, s, &Grid { u, z, cols: &c, rows: &rows, win: &REAR, ..GRID }); return }
    if k.m.l == 2 { k.grid(s, &Grid { u, z, cols: &c, rows: &rows, win, ..GRID }) }
    else {
        if last > z[0] { windows(k, s, &Grid { u, z: [z[0], last], cols: &c, rows: &rows[..rows.len() - 1], win, ..GRID }) }
        let holes: Vec<Hole> = c.iter().map(|c| Hole { u: *c, z: rows[rows.len() - 1], arch: (c[1] - c[0]) / 2.0 }).collect();
        k.panel(s, "Wall", u, [last.max(z[0]), z[1]], 0.0, &holes);
        for h in &holes { k.win(s, h, 0.0, "Wall", &Win { over: Over::Ring("Stone", 0.22), ..*win }) }
    }
    let half = 0.29;
    for i in 0..=c.len() {
        let m = cl(edge(s, &c, i), half, s.l - half);
        if i == 0 || i == c.len() { k.bx(s, "Stone", [m - half, m + half], [0.0, 0.16], z, "bkt") } else { k.pier(s, "Stone", [m - half, m + half], [0.0, 0.16], z, false) }
        if k.m.near() { for (y, h, more) in [(z[0], 0.30, 0.06), (z[1] - 0.72, 0.30, 0.10)] { k.bx(s, "Stone", [m - half - more, m + half + more], [0.0, 0.16 + more], [y, y + h], "kb") } }
    }
}
/// White gables over the first windows of what stands forward.
fn gables(k: &mut Kit, s: &Side, z: f64) {
    if !s.street() || !k.m.mid() { return }
    let c = cols(s);
    for c in parts(s, c.len()).into_iter().filter(|p| !p.1).flat_map(|p| c[p.0].to_vec()) {
        let (m, half, w, h) = ((c[0] + c[1]) / 2.0, (c[1] - c[0]) / 2.0 + 0.34, 0.26, 0.52);
        k.m.poly("Stone", &[s.at(m - half, w, z), s.at(m + half, w, z), s.at(m, w, z + h)]);
        k.m.quad("Stone", s.at(m - half, 0.0, z), s.at(m - half, w, z), s.at(m, w, z + h), s.at(m, 0.0, z + h));
        k.m.quad("Stone", s.at(m + half, w, z), s.at(m + half, 0.0, z), s.at(m, 0.0, z + h), s.at(m, w, z + h));
        k.strip(s, "Stone", Some([m - half, m + half]), 0.0, w, z, false);
    }
}
/// Stones up the corners of the house, long and short in turn, five to a floor. (Never inside a front: a white strip there.)
fn quoins(k: &mut Kit, s: &Side, u: V2, z: V2) {
    // (their thickness where the next side has none: one looks behind them there)
    let o = k.m.pick(0.04, 0.04, 0.02);
    for (a, w, open) in [(u[0], [0.0, o], u[0] == 0.0 && s.main()), (u[1], [o, 0.0], u[1] == s.l && !s.main())] { if open { k.m.quad("Stone", s.at(a, w[0], z[0]), s.at(a, w[1], z[0]), s.at(a, w[1], z[1]), s.at(a, w[0], z[1])) } }
    let ends = [(u[0], 0.0, u[0] == 0.0), (u[1], -1.0, u[1] == s.l)];
    if k.m.l == 2 { for (a, d, _) in ends.iter().filter(|e| e.2) { let a = a + d * 0.5; k.quad(s, "Stone", [a, a + 0.5], z, o) } return }
    let n = ((z[1] - z[0]) / FL * 5.0).round();
    let h = (z[1] - z[0]) / n;
    for i in 0..n as i32 {
        let (l, y) = (if i % 2 == 0 { 0.74 } else { 0.44 }, z[0] + h * i as f64);
        let gap = k.m.pick(0.015, 0.0, 0.0);
        for (a, d, _) in ends.iter().filter(|e| e.2) { let a = a + d * l; k.quad(s, "Stone", [a, a + l], [y + gap, y + h - gap], o) }
    }
}

/// The street level in limestone, the door in its middle: 1 an arcade of windows, 2 an arcade of shops, 3 tall windows and a porch.
fn ground(k: &mut Kit, s: &Side, kind: u8, win: &Win) {
    let (c, l) = (cols(s), s.span(OUT));
    if !s.street() { k.grid(s, &Grid { mat: "Base", u: l, z: [0.0, GH], w: OUT, cols: &c, rows: &[[1.1, 3.6]], win: &REAR, ..GRID }); return }
    let door = if s.main() { c.len() / 2 } else { c.len() };
    let pitch = if c.len() > 1 { c[1][0] - c[0][0] } else { s.l };
    let half = [0.98f64, 1.24, 0.78][kind.clamp(1, 3) as usize - 1].min(pitch / 2.0 - 0.28);
    let mut holes: Vec<Hole> = c.iter().map(|c| { let m = (c[0] + c[1]) / 2.0; Hole { u: [m - half, m + half], z: if kind == 2 { [0.0, GH - 0.62] } else if kind == 1 { [0.95, GH - 0.62] } else { [0.95, GH - 0.95] }, arch: if kind == 3 { 0.0 } else { half } } }).collect();
    if let Some(h) = holes.get_mut(door) { let (m, half) = (h.mid(), 1.22f64.min(pitch / 2.0 - 0.2).max(0.8)); *h = hole([m - half, m + half], 0.0, GH - 1.0) }
    k.panel(s, "Base", l, [0.0, GH], OUT, &holes);
    let arch = Win { deep: 0.32, over: if kind == 3 { Over::Splay("Stone", 0.42) } else { Over::Ring("Stone", 0.30) }, panes: if kind == 3 { win.panes } else { Panes::Tee(3) }, ..*win };
    for (i, h) in holes.iter().enumerate() {
        if i == door {
            let porch = kind == 3 && s.l > 7.0;
            k.entrance(s, h, OUT, "Base", &Entry { stone: if porch { "" } else { "Stone" }, cover: if porch { Cover::None } else { Cover::Cloth("Canopy") }, lamps: !porch, ..ENTRY });
            if porch { portico(k, s, h.mid(), (pitch * 1.5 - 0.45).min(s.l / 2.0 - 0.3)) }
        }
        else if kind == 2 { k.shop(s, h, OUT, "Base", &Shop { deep: 0.45, ..SHOP }, if i % 2 == 0 { Some(0.5) } else { None }); ring(k, s, h, OUT, 0.30) }
        else { k.win(s, h, OUT, "Base", &arch) }
    }
}
/// A porch of columns before the door, with a balustrade on its flat roof.
fn portico(k: &mut Kit, s: &Side, m: f64, half: f64) {
    let (out, z) = (1.85, GH - 0.62);
    let u = [m - half, m + half];
    k.bx(s, "Foot", [u[0] - 0.25, u[1] + 0.25], [OUT, out + 0.1], [0.0, 0.14], "kb");
    for i in 0..4 {
        let x = [half - 0.32, half - 1.02][(i == 1 || i == 2) as usize] * if i < 2 { -1.0 } else { 1.0 };
        column(k, s.p(m + x, out - 0.34), 0.24, [0.14, z], "Stone");
    }
    k.bx(s, "Stone", u, [OUT, out], [z, z + 0.42], "k");
    k.bx(s, "Stone", [u[0] - 0.16, u[1] + 0.16], [OUT, out + 0.16], [z + 0.42, z + 0.62], "k");
    for (i, b) in jut(s, u, out, 0.0).iter().enumerate() { let at: Vec<f64> = if i == 1 { vec![0.0, half, 2.0 * half] } else { vec![0.0, b.l] }; balustrade(k, b, &at, z + 0.62, 0.85) }
}
/// A round column with its plinth and capital.
fn column(k: &mut Kit, p: V2, r: f64, z: V2, mat: &str) {
    let n = k.m.pick(12, 6, 4);
    let (lo, hi) = (z[0] + r * 0.5, z[1] - r * 0.7);
    k.m.bx(mat, p[0] - r * 1.35, p[1] - r * 1.35, z[0], p[0] + r * 1.35, p[1] + r * 1.35, lo, "b");
    k.m.loft(mat, &ngon(p[0], p[1], r, n, 0.5), &ngon(p[0], p[1], r * 0.86, n, 0.5), lo, hi);
    k.m.bx(mat, p[0] - r * 1.3, p[1] - r * 1.3, hi, p[0] + r * 1.3, p[1] + r * 1.3, z[1], "t");
}
/// The stones round an arch, and its keystone.
fn ring(k: &mut Kit, s: &Side, h: &Hole, w: f64, t: f64) {
    let (n, r, m, z) = (k.m.pick(12, 6, 4), h.arch, h.mid(), h.z[1] - h.arch);
    let q = |i: usize, r: f64| { let a = std::f64::consts::PI * (1.0 - i as f64 / n as f64); s.at(m + a.cos() * r, w + 0.03, z + a.sin() * r) };
    for i in 0..n { k.m.quad("Stone", q(i, r), q(i + 1, r), q(i + 1, r + t), q(i, r + t)) }
    if k.m.near() { k.bx(s, "Stone", [m - 0.15, m + 0.15], [w, w + 0.10], [h.z[1] - 0.05, h.z[1] + t + 0.08], "kb") }
}

/// The white cornice: a frieze, brackets on the streets, and a crown `big` metres deep.
fn cornice(k: &mut Kit, ss: &[Side], z: f64, big: f64) -> f64 {
    let t = k.steps(ss, "Stone", z, 0.0, &[[0.31, 0.08], [0.12, 0.18], [0.30, 0.24]]);
    if k.m.mid() { for s in ss { if s.street() { let n = (s.l / 0.80).round() as usize; let at: Vec<f64> = (0..n).map(|i| (i as f64 + 0.5) * s.l / n as f64).collect(); k.row(s, "Stone", &at, 0.22, t - 0.24, [0.22, 0.24, big * 0.88 - 0.22]) } } }
    k.steps(ss, "Stone", t, 0.0, &[[0.16, big * 0.90], [0.18, big * 1.02], [0.08, big * 1.06]])
}
/// What stands on the cornice: a balustrade on the streets, a wall of brick as high behind; over the middle of a long main front a gable.
fn crown(k: &mut Kit, ss: &[Side], z: f64, gabled: bool) {
    let h = 1.15;
    for s in ss {
        if !s.street() { k.bx(s, "Wall", [0.0, s.l], [-0.41, 0.0], [z - 0.2, z + h - 0.14], "b"); k.bx(s, "Stone", [0.0, s.l], [-0.47, 0.09], [z + h - 0.14, z + h], ""); continue }
        let c = cols(s);
        let p = parts(s, c.len());
        let mid = (gabled && s.main() && p.len() > 4).then_some(p.len() / 2);
        let mut at: Vec<f64> = vec![0.0];
        for (i, (r, _)) in p.iter().enumerate() {
            let (a, b) = (edge(s, &c, r.start), edge(s, &c, r.end));
            if mid == Some(i) { balustrade(k, s, &at, z, h); gable(k, s, [a, b], z); at = vec![b]; continue }
            // (a pedestal where a line of quoins ends, and one every other window or so between)
            let m = ((b - a) / (2.0 * PITCH)).round().max(1.0) as usize;
            at.extend((1..=m).map(|i| a + (b - a) * i as f64 / m as f64));
        }
        balustrade(k, s, &at, z, h);
    }
}
/// A white gable with a round window.
fn gable(k: &mut Kit, s: &Side, u: V2, z: f64) {
    let (m, h, t) = ((u[0] + u[1]) / 2.0, (u[1] - u[0]) * 0.19, 0.36);
    let (b, f, o) = (-0.44, 0.34, 0.98);
    let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
    k.m.poly("Stone", &[q(u[0], f, z), q(u[1], f, z), q(m, f, z + h)]);
    k.m.poly("Stone", &[q(u[1], b, z), q(u[0], b, z), q(m, b, z + h)]);
    // its two slopes: slabs that reach as far out as the cornice under them
    for (a, left) in [(u[0] - 0.5, true), (u[1] + 0.5, false)] {
        let mut slab = |p: [V3; 4]| if left { k.m.poly("Stone", &p) } else { k.m.poly("Stone", &[p[3], p[2], p[1], p[0]]) };
        slab([q(a, o, z), q(m, o, z + h), q(m, o, z + h + t), q(a, o, z + t)]);
        slab([q(a, b, z + t), q(a, o, z + t), q(m, o, z + h + t), q(m, b, z + h + t)]);
        slab([q(a, b, z), q(a, o, z), q(a, o, z + t), q(a, b, z + t)]);
        slab([q(m, b, z + h), q(a, b, z), q(a, b, z + t), q(m, b, z + h + t)]);
        slab([q(m, b, z + h), q(m, o, z + h), q(a, o, z), q(a, b, z)]);
    }
    if !k.m.mid() { return }
    let (r, n, c) = (h * 0.27, k.m.pick(16, 8, 8), z + h * 0.40);
    let round = |r: f64, w: f64| -> Vec<V3> { (0..n).map(|i| { let t = std::f64::consts::TAU * i as f64 / n as f64; s.at(m + t.cos() * r, w, c + t.sin() * r) }).collect() };
    k.m.poly("Frame", &round(r + 0.18, f + 0.04));
    k.m.poly("Iron", &round(r, f + 0.06));
}
/// A balustrade between pedestals `at` along a wall: a foot, turned posts, a rail.
fn balustrade(k: &mut Kit, s: &Side, at: &[f64], z: f64, h: f64) {
    let half = 0.27;
    let step = [0.36, 0.50, 0.90][k.lean as usize];
    for u in at { let u = cl(*u, half, s.l - half); k.bx(s, "Stone", [u - half, u + half], [-0.46, 0.06], [z, z + h + 0.10], "b") }
    for a in at.windows(2) {
        let (a, b) = (a[0].max(half) + half, a[1].min(s.l - half) - half);
        if !k.m.near() {
            // (what the posts cover as one tone, under a white rail)
            let (u, y) = ([a - half, b + half], [z, z + h - 0.17]);
            k.quad(s, "Rail", u, y, -0.06);
            k.quad(s, "Stone", u, [y[1], z + h], -0.02);
            k.strip(s, "Stone", Some(u), -0.38, -0.02, z + h, true);
            k.m.quad("Rail", s.at(u[1], -0.34, z), s.at(u[0], -0.34, z), s.at(u[0], -0.34, z + h), s.at(u[1], -0.34, z + h));
            continue;
        }
        k.bx(s, "Stone", [a, b], [-0.36, -0.04], [z, z + 0.18], "blr");
        k.bx(s, "Stone", [a, b], [-0.38, -0.02], [z + h - 0.17, z + h], "lr");
        let n = ((b - a) / step).round().max(1.0) as usize;
        for i in 0..n { let u = a + (b - a) * (i as f64 + 0.5) / n as f64; k.bx(s, "Stone", [u - 0.085, u + 0.085], [-0.285, -0.115], [z + 0.18, z + h - 0.17], "bt") }
    }
}

/// A steep hipped roof of slate with `rows` floors in it: white dormers, a railed deck, tall chimneys at its ends.
fn slate(k: &mut Kit, r: [f64; 4], z: f64, rows: i32) {
    let high = FL * rows as f64;
    let run = (high * 0.62).min((r[2] - r[0]).min(r[3] - r[1]) * 0.24);
    let hi = [r[0] + run, r[1] + run, r[2] - run, r[3] - run];
    k.m.loft("Slate", &block(r, 0.0), &block(hi, 0.0), z, z + high);
    let ss = sides(&block(r, 0.0));
    for s in &ss {
        // (the chimneys take the ends of the house, the dormers what is left)
        let stacks: Vec<f64> = if s.o[0].abs() > 0.5 { if s.l > 15.0 { vec![s.l * 0.27, s.l * 0.73] } else { vec![s.l * 0.5] } } else { vec![] };
        for u in &stacks { chimney(k, s, *u, -run * 0.62, [z + high * 0.4, z + high + 2.3]) }
        for j in 0..rows {
            let y = z + FL * j as f64;
            let w = -run * j as f64 / rows as f64;
            for c in cols(s) {
                let m = (c[0] + c[1]) / 2.0;
                let clear = 0.9 - w + run * 2.9 / high;
                if m < clear || m > s.l - clear || stacks.iter().any(|u| (u - m).abs() < 2.0) { continue }
                dormer(k, s, m, w, y, run / high);
            }
        }
    }
    let top = k.steps(&sides(&block(hi, 0.0)), "Stone", z + high - 0.12, 0.0, &[[0.12, 0.10], [0.14, 0.22]]);
    let ring = block(hi, 0.0);
    k.roof(&ring, z + high, top - z - high - 0.13, "Stone", "Stone", "Roof", false);
    for s in &sides(&ring) { let n = (s.l / 5.0).round().max(1.0) as usize; let at: Vec<f64> = (0..=n).map(|i| s.l * i as f64 / n as f64).collect(); balustrade(k, s, &at, top, 0.95) }
    let mid = run * 0.5;
    k.area(&block([r[0] + mid, r[1] + mid, r[2] - mid, r[3] - mid], 0.0), rows);
}
/// A dormer whose foot is `w` out from the eaves at `z`, on a roof that goes back `slope` metres for each it rises.
fn dormer(k: &mut Kit, s: &Side, m: f64, w: f64, z: f64, slope: f64) {
    let (a, b, f) = (m - 0.82, m + 0.82, w - 0.25);
    let (y0, y1, y2) = (z + 0.35, z + 2.45, z + 3.05);
    let back = |y: f64| w - slope * (y - z);
    let q = |u: f64, w: f64, y: f64| s.at(u, w, y);
    k.grid(s, &Grid { mat: "Stone", u: [a, b], z: [z + 0.1, y1], w: f, cols: &[[m - 0.55, m + 0.55]], rows: &[[y0 + 0.35, y1 - 0.12]], win: &Win { panes: Panes::Sash(3, 2), deep: 0.12, bar: 0.07, ..WIN }, ..GRID });
    k.m.poly("Slate", &[q(a, back(z), z), q(a, f, z), q(a, f, y1), q(a, back(y1), y1)]);
    k.m.poly("Slate", &[q(b, f, z), q(b, back(z), z), q(b, back(y1), y1), q(b, f, y1)]);
    let (e, o) = (0.14, f + 0.16);
    k.m.quad("Slate", q(a - e, back(y1), y1), q(a - e, o, y1), q(m, o, y2), q(m, back(y2), y2));
    k.m.quad("Slate", q(b + e, o, y1), q(b + e, back(y1), y1), q(m, back(y2), y2), q(m, o, y2));
    k.m.poly("Stone", &[q(a - e, o, y1 - 0.12), q(b + e, o, y1 - 0.12), q(b + e, o, y1), q(m, o, y2), q(a - e, o, y1)]);
    if k.m.mid() { k.strip(s, "Stone", Some([a - e, b + e]), f, o, y1 - 0.12, false) }
}
/// A tall stack of brick with a white cap and pots.
fn chimney(k: &mut Kit, s: &Side, u: f64, w: f64, z: V2) {
    let (a, d) = (1.05, 0.48);
    k.bx(s, "Wall", [u - a, u + a], [w - d, w + d], [z[0], z[1] - 0.45], "bt");
    k.bx(s, "Stone", [u - a - 0.12, u + a + 0.12], [w - d - 0.12, w + d + 0.12], [z[1] - 0.45, z[1] - 0.2], "");
    k.bx(s, "Wall", [u - a, u + a], [w - d, w + d], [z[1] - 0.2, z[1]], "b");
    if k.m.near() { for i in 0..3 { let p = s.p(u + (i as f64 - 1.0) * 0.62, w); k.m.prism("Pot", &ngon(p[0], p[1], 0.17, 8, 0.0), z[1], z[1] + 0.55, Some("Iron"), None) } }
}
