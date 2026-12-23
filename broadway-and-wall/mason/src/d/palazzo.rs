//! PALAZZO OFFICE, after the shipping offices of lower Broadway, 1921: limestone in cut blocks, giant arches through a base three
//! floors high, a plain shaft of even windows, and at the top two floors of columns under a very deep cornice. Shapes: the
//! great cornice; a smaller tier of columns set back above it; end pavilions that stand forward, and an attic over the cornice.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot, Tray};
use std::ops::Range;

const GH: f64 = 5.4;
const FL: f64 = 3.7;
/// a window from the floor: its sill and its head
const SILL: f64 = 0.62;
const HEAD: f64 = 2.94;
const WIDE: f64 = 1.62;
const PITCH: f64 = 2.95;
/// how far the base stands out, and how far the wall behind the columns stands back
const OUT: f64 = 0.30;
const DEEP: f64 = 0.95;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.55, lot.d / 2.0 - 0.55, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let up = match lot.shape { 2 => (n as f64 * 0.2).round().clamp(1.0, 5.0) as i32, 3 => if n >= 20 { 2 } else { 1 }, _ => 0 };
    // to the great cornice: a base of arches, a shaft, and floors behind columns
    let main = n - up;
    let base = if main >= 28 { 4 } else if main >= 7 { 3 } else { 2 };
    k.foot(base);
    let top = if main >= 28 { 3 } else if main >= base + 2 { 2 } else { 1 };
    let r = [-hw, -hd, hw, hd];
    let (ring, ss, parts) = plan(r, if lot.shape == 3 { 0.7 } else { 0.0 });

    let end = k.z(base) - 0.35;
    for p in &parts { foot(&mut k, p, lot.ground, base, end) }
    let mut z = k.steps(&ss, "Stone", end, 0.0, &[[0.22, OUT + 0.06], [0.12, OUT + 0.18], [0.20, OUT + 0.24], [0.14, OUT + 0.62], [0.16, OUT + 0.74]]);
    if k.m.near() { for s in ss.iter().filter(|s| s.street()) { dentils(&mut k, s, OUT + 0.24, end + 0.36, 0.30) } }
    // the shaft, with a thin course every five floors or so, and a deep one under the last of them (on a tall one over the first too)
    let (shaft, roof) = (main - top, k.z(main));
    let q = ((shaft - base) as f64 / 5.0).round().max(1.0) as i32;
    if shaft > base { for i in 0..q {
        let (a, b) = (base + (shaft - base) * i / q, base + (shaft - base) * (i + 1) / q);
        let y = if b == shaft { k.z(b) - 0.25 } else { k.z(b) };
        let deep = |i: i32| q > 2 && i == q - 1 || q > 5 && i == 1;
        for p in &parts { middle(&mut k, p, [z, y], a..b, i == 0 || deep(i)) }
        z = if b < shaft && !deep(i + 1) { k.steps(&ss, "Stone", y, 0.0, &[[0.14, 0.15], [0.12, 0.27]]) } else { k.steps(&ss, "Stone", y, 0.0, &[[0.20, 0.14], [0.16, 0.42], [0.14, 0.50]]) };
    } }
    let over = roof - 0.70;
    for p in &parts { order(&mut k, p, [z, over], shaft..main) }
    let big = if main >= 24 { 1.15 } else if main >= 8 { 1.0 } else { 0.85 };
    let crown = cornice(&mut k, &ss, over, big);
    k.area(&ring, main);
    match lot.shape {
        2 => {
            k.roof(&ring, roof, crown - roof - 0.13, "Wall", "Stone", "Roof", true);
            let i = (slim * 0.12).clamp(1.5, 3.6);
            let r = [-hw + i, -hd + i, hw - i, hd - i];
            let (ring, ss, parts) = plan(r, 0.0);
            let end = k.z(n);
            let z = k.steps(&ss, "Stone", roof, 0.0, &[[crown - roof + 0.1, 0.0], [0.20, 0.26]]);
            for p in &parts { order(&mut k, p, [z, end - 0.70], main..n) }
            let crown = cornice(&mut k, &ss, end - 0.70, 0.62);
            k.roof(&ring, end, crown - end - 0.13 + 0.35, "Wall", "Stone", "Roof", false);
            k.area(&ring, up);
        }
        3 => {
            let end = k.z(n);
            for p in &parts { attic(&mut k, p, [crown, end], main..n) }
            let t = k.steps(&ss, "Stone", end, 0.0, &[[0.24, 0.10], [0.16, 0.42], [0.20, 0.55]]);
            // (the free roof keeps clear of the caps on the pavilions)
            k.roof(&ring, end, t - end + 0.3, "Wall", "Stone", "Roof", true);
            k.info.trays.push(Tray { x0: -hw + 0.46, y0: -hd + 1.3, x1: hw - 1.3, y1: hd - 0.46, z: end + 0.02 });
            for p in parts.iter().filter(|p| p.kind == Kind::End) { k.bx(&p.s, "Wall", [0.0, p.s.l], [-1.1, 0.0], [t, t + 1.0], "b"); k.bx(&p.s, "Stone", [-0.1, p.s.l + 0.1], [-1.2, 0.1], [t + 1.0, t + 1.25], "") }
            k.area(&ring, up);
        }
        _ => k.roof(&ring, roof, crown - roof - 0.13 + 0.55, "Wall", "Stone", "Roof", false),
    }
    k.info
}

#[derive(Clone, Copy, PartialEq)]
enum Kind { End, Middle, Back, Edge }
/// A stretch of a front and its windows: a solid end, the middle with the arches and the columns, a back, or the edge of a
/// pavilion. `arches`: how many giant arches; `solid`: how much bare wall at its ends stands before the columns.
struct Part { s: Side, c: Vec<V2>, kind: Kind, arches: usize, solid: f64 }
/// The outline, its walls and their stretches. `out`: how far the pavilions stand in front of the rest.
fn plan(r: [f64; 4], out: f64) -> (Vec<V2>, Vec<Side>, Vec<Part>) {
    let [x0, y0, x1, y1] = r;
    let flat = sides(&block(r, 0.0));
    // an even number of windows, so that each arch takes two and one stands in the middle
    let fronts: Vec<(usize, usize, f64, f64)> = flat[..2].iter().map(|s| {
        let n = 2 * (s.l / PITCH / 2.0).round().max(1.0) as usize;
        let e = match n { 2 | 6 => 0, 4 | 8 => 1, 10..=17 => 2, _ => 3 };
        let solid = if e == 0 { 1.0 } else { 0.6 };
        (n, e, solid, (s.l - 2.0 * solid) / n as f64)
    }).collect();
    let stop = |i: usize| { let f = fronts[i]; f.2 + f.3 * f.1 as f64 };
    let (a, b) = (stop(0), stop(1));
    let out = if fronts.iter().any(|f| f.1 == 0) { 0.0 } else { out };
    let ring = if out == 0.0 { block(r, 0.0) } else { vec![[x0, y0], [x0 + a, y0], [x0 + a, y0 + out], [x1 - a, y0 + out], [x1 - a, y0], [x1, y0], [x1, y0 + b], [x1 - out, y0 + b], [x1 - out, y1 - b], [x1, y1 - b], [x1, y1], [x0, y1]] };
    let ss = sides(&ring);
    let mut parts = vec![];
    for (i, s) in flat[..2].iter().enumerate() {
        let (n, e, solid, one) = fronts[i];
        let cols = |a: usize, b: usize, from: f64| (a..b).map(|j| { let m = solid + one * (j as f64 + 0.5) - from; let w = WIDE.min(one - 0.7); [m - w / 2.0, m + w / 2.0] }).collect::<Vec<V2>>();
        let arches = { let a = ((n - 2 * e) / 2).min((n as f64 * 0.34).round() as usize).clamp(1, 9); a - (a + 1) % 2 };
        if e == 0 { parts.push(Part { s: *s, c: cols(0, n, 0.0), kind: Kind::Middle, arches, solid }); continue }
        let at = stop(i);
        let own = if out > 0.0 { [ss[5 * i], ss[5 * i + 2], ss[5 * i + 4]] } else { [s.part(0.0, at), s.part(at, s.l - at), s.part(s.l - at, s.l)] };
        parts.push(Part { s: own[0], c: cols(0, e, 0.0), kind: Kind::End, arches: 0, solid });
        parts.push(Part { s: own[1], c: cols(e, n - e, at), kind: Kind::Middle, arches, solid: 0.0 });
        parts.push(Part { s: own[2], c: cols(n - e, n, s.l - at), kind: Kind::End, arches: 0, solid });
        if out > 0.0 { for j in [1, 3] { parts.push(Part { s: ss[5 * i + j], c: vec![], kind: Kind::Edge, arches: 0, solid }) } }
    }
    for s in &flat[2..] { parts.push(Part { s: *s, c: spread(s.l, 1.0, PITCH * 1.4, 1.5), kind: Kind::Back, arches: 0, solid: 0.0 }) }
    (ring, ss, parts)
}
/// from afar a deep window shows less of its glass: its sill hides the foot of it
fn sill(k: &Kit) -> f64 { SILL + k.m.pick(0.0, 0.0, 0.24) }
const PANE: Win = Win { deep: 0.34, bar: 0.10, sill: "Stone", ..WIN };

// ------------------------------------------------------------------------------------------------------------ the base
/// The base under a stretch of a front, up to `top`. `kind`: 1 tall windows, 2 shops, 3 arches one walks into.
fn foot(k: &mut Kit, p: &Part, kind: u8, floors: i32, top: f64) {
    let s = &p.s;
    let u = s.span(OUT);
    if p.kind != Kind::Middle { bays(k, s, u, &p.c, kind == 2 && p.kind == Kind::End, floors, top, p.kind != Kind::Back); return }
    // the arches in its middle, two windows wide each, and what is left at both sides of them
    let n = p.c.len();
    let side = (n - 2 * p.arches) / 2;
    let one = if n > 1 { p.c[1][0] - p.c[0][0] } else { s.l };
    let half = one * p.arches as f64;
    let (a, b) = (s.l / 2.0 - half, s.l / 2.0 + half);
    let ends = if side == 0 { u } else { bays(k, s, [u[0], a], &p.c[..side], kind == 2, floors, top, true); bays(k, s, [b, u[1]], &p.c[n - side..], kind == 2, floors, top, true); [a, b] };
    arcade(k, s, ends, [a, b], p.arches, kind, floors, top);
}
/// Plain bays of the base: a window on every floor, or a shop under them.
#[allow(clippy::too_many_arguments)]
fn bays(k: &mut Kit, s: &Side, u: V2, c: &[V2], shops: bool, floors: i32, top: f64, dressed: bool) {
    let y = if shops { GH - 0.30 } else { 0.0 };
    if shops {
        let wide = (if c.len() > 1 { c[1][0] - c[0][0] } else { PITCH }) - 0.72;
        let holes: Vec<Hole> = c.iter().map(|c| { let m = (c[0] + c[1]) / 2.0; hole([m - wide / 2.0, m + wide / 2.0], 0.0, GH - 0.85) }).collect();
        k.panel(s, "Base", u, [0.0, y], OUT, &holes);
        for (i, h) in holes.iter().enumerate() { k.shop(s, h, OUT, "Base", &Shop { frame: "Bronze", awning: "Awning", deep: 0.5, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
    }
    else {
        let (a, b) = (s.span(OUT), s.span(OUT + 0.10));
        k.bx(s, "Stone", [if u[0] == a[0] { b[0] } else { u[0] }, if u[1] == a[1] { b[1] } else { u[1] }], [OUT, OUT + 0.10], [0.0, 0.9], "kb");
    }
    let mut rows: Vec<V2> = if shops { vec![] } else { vec![[1.05, 4.15]] };
    rows.extend(k.rows(1, floors, sill(k), HEAD - 0.1));
    let win = if dressed { Win { trim: "Stone", trim_w: 0.20, frame: "Bronze", ..PANE } } else { PANE };
    k.grid(s, &Grid { mat: "Base", u, z: [y, top], w: OUT, cols: c, rows: &rows, win: &win, ..GRID });
}
/// Giant arches through the whole base, `n` of them between `at`; the wall reaches from `u` to `u`.
#[allow(clippy::too_many_arguments)]
fn arcade(k: &mut Kit, s: &Side, u: V2, at: V2, n: usize, kind: u8, floors: i32, top: f64) {
    let one = (at[1] - at[0]) / n as f64;
    let r = (one / 2.0 - 0.72).min(2.4);
    let crown = top - 0.95;
    let deep = if kind == 3 { 2.2 } else { 0.95 };
    let door = if s.main() { n / 2 } else { n };
    let holes: Vec<Hole> = (0..n).map(|i| { let m = at[0] + one * (i as f64 + 0.5); Hole { u: [m - r, m + r], z: [if kind == 1 && i != door { k.m.pick(0.95, 0.95, 1.7) } else { 0.0 }, crown], arch: r } }).collect();
    k.panel(s, "Base", u, [0.0, top], OUT, &holes);
    let back = OUT - deep;
    for (i, h) in holes.iter().enumerate() {
        k.win(s, h, OUT, "Base", &Win { panes: Panes::Leaves(3), deep, bar: 0.15, frame: "Bronze", over: Over::Ring("Stone", 0.52), ..WIN });
        if !k.m.near() { jambs(k, s, "Base", h.u, [back, OUT], [h.z[0], crown - r]) }
        // the floors behind it
        for f in 1..floors { let y = k.z(f); if y < crown - r * 0.6 { k.bx(s, "Bronze", h.u, [back, back + 0.14], [y - 0.45, y + 0.42], "kblr") } }
        let m = h.mid();
        if i == door {
            k.bx(s, "Bronze", [m - 1.55, m + 1.55], [back, back + 0.32], [0.0, 3.75], "kb");
            k.bx(s, "Bronze", [m - 1.75, m + 1.75], [back, back + 0.46], [3.75, 4.0], "k");
            k.door(s, [m - 1.2, m + 1.2], 0.0, 3.2, back + 0.44, "Bronze", "Shop", 2);
        } else if kind == 2 {
            k.shop(s, &hole(h.u, 0.0, GH - 0.55), OUT - 0.40, "Base", &Shop { frame: "Bronze", deep: 0.40, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 }));
            k.bx(s, "Bronze", h.u, [back, OUT - 0.22], [GH - 0.55, GH - 0.35], "blr");
        }
        if kind == 3 && k.m.near() { k.bx(s, "Glow", [m - 0.22, m + 0.22], [back + 0.9, back + 1.34], [4.7, 5.5], "t"); k.bx(s, "Iron", [m - 0.28, m + 0.28], [back + 0.84, back + 1.40], [5.5, 5.62], ""); k.bx(s, "Iron", [m - 0.02, m + 0.02], [back + 1.1, back + 1.14], [5.62, crown - 0.1], "tb") }
    }
    // the piers between them: a plinth, a moulding where the arches spring, a round shield over it
    let spring = crown - r;
    for i in 0..=n {
        let (a, b) = (if i == 0 { at[0] } else { holes[i - 1].u[1] }, if i == n { at[1] } else { holes[i].u[0] });
        if b - a < 0.3 { continue }
        k.bx(s, "Stone", [a, b], [OUT, OUT + 0.10], [0.0, 0.9], "kb");
        k.bx(s, "Stone", [a, b], [OUT, OUT + 0.14], [spring - 0.2, spring + 0.14], "k");
        if i > 0 && i < n && k.m.near() { let (m, y) = ((a + b) / 2.0, crown - r * 0.35); let t = |i: usize, w: f64| { let a = std::f64::consts::TAU * i as f64 / 12.0; s.at(m + a.cos() * 0.5, w, y + a.sin() * 0.5) }; let f: Vec<V3> = (0..12).map(|i| t(i, OUT + 0.14)).collect(); k.m.poly("Stone", &f); for i in 0..12 { k.m.quad("Stone", t(i, OUT), t(i + 1, OUT), t(i + 1, OUT + 0.14), t(i, OUT + 0.14)) } }
    }
}

// ------------------------------------------------------------------------------------------------------------ the shaft and the top
/// Some floors of the shaft: even windows, in the middle of a front with panels between them. `first`: small cornices over the lowest.
fn middle(k: &mut Kit, p: &Part, z: V2, floors: Range<i32>, first: bool) {
    let rows = k.rows(floors.start, floors.end, sill(k), HEAD);
    let (s, u) = (&p.s, [0.0, p.s.l]);
    let g = Grid { u, z, cols: &p.c, rows: &rows, win: &PANE, ..GRID };
    match p.kind { Kind::Middle => k.grid(s, &Grid { apron: "Panel", ..g }), _ => k.grid(s, &g) }
    if first && k.m.mid() && matches!(p.kind, Kind::Middle | Kind::End) { for c in &p.c { let y = rows[0][1] + 0.12; k.bx(s, "Stone", [c[0] - 0.22, c[1] + 0.22], [0.0, 0.30], [y, y + 0.22], "k") } }
}
/// The floors under the great cornice: behind columns in the middle of a street front, between flat pilasters at its ends.
fn order(k: &mut Kit, p: &Part, z: V2, floors: Range<i32>) {
    let rows = k.rows(floors.start, floors.end, sill(k), HEAD - 0.1);
    let s = &p.s;
    let (a, b) = (p.solid, s.l - p.solid);
    if p.kind != Kind::Middle {
        k.grid(s, &Grid { u: [0.0, s.l], z, cols: &p.c, rows: &rows, win: &PANE, ..GRID });
        if p.kind == Kind::End { for u in ends(p) { pilaster(k, s, u, z) } }
        return;
    }
    for u in [[0.0, a], [b, s.l]] { k.quad(s, "Wall", u, z, 0.0) }
    let back = -DEEP;
    let win = Win { frame: "Bronze", sill: "", deep: 0.25, ..PANE };
    k.grid(s, &Grid { u: [a, b], z, w: back, cols: &p.c, rows: &rows, win: &win, apron: "Panel", ..GRID });
    jambs(k, s, "Wall", [a, b], [back, 0.0], z);
    k.strip(s, "Stone", Some([a, b]), back, 0.0, z[0], true);
    k.strip(s, "Stone", Some([a, b]), back, 0.0, z[1], false);
    let r = 0.40;
    for c in p.c.windows(2) { column(k, s.p((c[0][1] + c[1][0]) / 2.0, -r - 0.02), r, z) }
    if p.solid > 0.0 { for u in [p.solid * 0.5, s.l - p.solid * 0.5] { pilaster(k, s, u, z) } }
}
/// The two sides of a recess in a front, between `w[0]` and `w[1]` out.
fn jambs(k: &mut Kit, s: &Side, mat: &str, u: V2, w: V2, z: V2) {
    k.m.quad(mat, s.at(u[0], w[1], z[0]), s.at(u[0], w[0], z[0]), s.at(u[0], w[0], z[1]), s.at(u[0], w[1], z[1]));
    k.m.quad(mat, s.at(u[1], w[0], z[0]), s.at(u[1], w[1], z[0]), s.at(u[1], w[1], z[1]), s.at(u[1], w[0], z[1]));
}
/// where the flat pilasters of an end stand: at both its edges, and between its windows
fn ends(p: &Part) -> Vec<f64> {
    let mut v = vec![0.42];
    v.extend(p.c.windows(2).map(|c| (c[0][1] + c[1][0]) / 2.0));
    v.push(p.s.l - 0.42);
    v
}
fn pilaster(k: &mut Kit, s: &Side, u: f64, z: V2) {
    let h = 0.36;
    if k.m.l == 2 { k.quad(s, "Stone", [u - h, u + h], z, 0.12); return }
    k.bx(s, "Stone", [u - h, u + h], [0.0, 0.16], z, "bkt");
    if k.m.near() { for (y, t, o) in [(z[0], 0.40, 0.07), (z[1] - 0.50, 0.50, 0.11)] { k.bx(s, "Stone", [u - h - o, u + h + o], [0.0, 0.16 + o], [y, y + t], "k") } }
}
/// A round column with its plinth and capital.
fn column(k: &mut Kit, p: V2, r: f64, z: V2) {
    if k.m.l == 2 { k.m.bx("Stone", p[0] - r * 0.85, p[1] - r * 0.85, z[0], p[0] + r * 0.85, p[1] + r * 0.85, z[1], "tb"); return }
    let n = k.m.pick(12, 6, 4);
    let (lo, hi, w) = (z[0] + 0.42, z[1] - 0.52, r * 1.12);
    k.m.bx("Stone", p[0] - w, p[1] - w, z[0], p[0] + w, p[1] + w, lo, "b");
    k.m.loft("Stone", &ngon(p[0], p[1], r, n, 0.5), &ngon(p[0], p[1], r * 0.87, n, 0.5), lo, hi);
    k.m.bx("Stone", p[0] - w, p[1] - w, hi + k.m.pick(0.16, 0.0, 0.0), p[0] + w, p[1] + w, z[1], "t");
    if k.m.near() { k.m.loft("Stone", &ngon(p[0], p[1], r * 0.87, n, 0.5), &ngon(p[0], p[1], r * 1.1, n, 0.5), hi, hi + 0.16) }
}
/// The attic over the cornice: low windows between short pilasters.
fn attic(k: &mut Kit, p: &Part, z: V2, floors: Range<i32>) {
    let rows: Vec<V2> = floors.clone().map(|f| [k.z(f).max(z[0]) + 0.40, k.z(f + 1) - 0.48]).filter(|r| r[1] - r[0] > 0.6).collect();
    let s = &p.s;
    k.grid(s, &Grid { u: [0.0, s.l], z, cols: &p.c, rows: &rows, win: &PANE, ..GRID });
    match p.kind { Kind::End => for u in ends(p) { pilaster(k, s, u, z) }, Kind::Middle => for c in p.c.windows(2) { pilaster(k, s, (c[0][1] + c[1][0]) / 2.0, z) }, _ => {} }
}
/// The great cornice: architrave, frieze, dentils, brackets and a crown that reaches 1.46 m out, times `big`.
fn cornice(k: &mut Kit, ss: &[Side], z: f64, big: f64) -> f64 {
    let b = big;
    let y = k.steps(ss, "Stone", z, 0.0, &[[0.45, 0.07], [0.10, 0.23], [0.62 * b, 0.05], [0.10, 0.16], [0.26, 0.20], [0.11, 0.38 * b], [0.42 * b, 0.40 * b]]);
    if k.m.mid() { for s in ss.iter().filter(|s| s.street() && s.l > 1.5) {
        if k.m.near() { dentils(k, s, 0.20, y - 0.42 * b - 0.11 - 0.25, 0.24) }
        let n = (s.l / 0.98).round() as usize;
        let at: Vec<f64> = (0..n).map(|i| (i as f64 + 0.5) * s.l / n as f64).collect();
        k.row(s, "Stone", &at, 0.40 * b, y - 0.38 * b, [0.32, 0.38 * b, 0.74 * b]);
    } }
    k.steps(ss, "Stone", y, 0.0, &[[0.20, 1.24 * b], [0.24 * b, 1.38 * b], [0.14, 1.46 * b]])
}
fn dentils(k: &mut Kit, s: &Side, w: f64, z: f64, h: f64) {
    let u = s.span(w);
    let n = ((u[1] - u[0]) / [0.46, 0.7, 1.1][k.lean as usize]).round().max(1.0) as usize;
    let at: Vec<f64> = (0..n).map(|i| u[0] + (i as f64 + 0.5) * (u[1] - u[0]) / n as f64).collect();
    k.row(s, "Stone", &at, w, z, [0.24, h, 0.15]);
}
