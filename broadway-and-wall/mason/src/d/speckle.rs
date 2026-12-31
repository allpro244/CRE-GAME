//! SPECKLED BRICK TOWER, after 175 East 82nd Street, New York, due 2027: one tall shaft of mottled brick, wide windows at its
//! corners and narrow ones between flat piers, a band of windows two floors tall half way up with louvres in their foot, and a
//! brick crown with upright slots. Shapes: corners that step in once, a middle that goes straight up, and a broad crown a bay
//! further in; a straight shaft from the street to its slotted top; small steps on all sides.
use crate::kit::*;
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Info, Lot, Tray};
use std::ops::Range;

const GH: f64 = 5.3;
const FL: f64 = 3.3;
/// the brick at a corner, a wide window, the pier beside it; a narrow window and the pier between two
const END: f64 = 1.15;
const WIDE: f64 = 3.3;
const SIDE: f64 = 1.15;
const NARROW: f64 = 1.42;
const PIER: f64 = 1.22;
/// how far the piers stand out, and how far beside a window they begin
const OUT: f64 = 0.26;
const REST: f64 = 0.10;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.10 - OUT, lot.d / 2.0 - 0.10 - OUT, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let q = [-hw, -hd, hw, hd];
    // the base: a little wider than the shaft
    let set = (slim * 0.040).clamp(0.8, 1.25);
    let low = if lot.shape != 2 && n >= 12 && slim > 11.0 { ((n as f64 * 0.17).round() as i32).clamp(3, 6) } else { 0 };
    let base = if lot.ground == 3 && n >= 7 { 2 } else if lot.shape == 2 && n >= 11 { 3 } else { 1 };
    k.foot(base);
    let ring = block(q, 0.0);
    let ss = sides(&ring);
    let mut z = street(&mut k, &ss, lot.ground, base);
    let mut from = base;
    let mut r = q;
    if low > 0 {
        let top = k.z(low);
        for (i, s) in ss.iter().enumerate() { let c = lay(s.l).0; walls(&mut k, s, &c, [z, top], base..low, i as i64); piers(&mut k, s, &c, [z, top + 0.75]) }
        k.roof(&ring, top, 0.95, "Wall", "Cope", "Roof", true);
        k.area(&ring, low);
        r = grow(q, -set);
        (z, from) = (top, low);
    }
    let ring = block(r, 0.0);
    let ss = sides(&ring);
    let slim = (r[2] - r[0]).min(r[3] - r[1]);
    let high = if n < 12 { 5.2 } else if n < 20 { 6.0 } else if n < 34 { 8.6 } else { 10.0 };
    // the floors over the shoulders, where the plan is wide enough for them
    let (cx, cy) = (lay(r[2] - r[0]), lay(r[3] - r[1]));
    let core = (r[2] - r[0] - 2.0 * cx.1).min(r[3] - r[1] - 2.0 * cy.1);
    let up = if n - from < 8 { 0 } else if lot.shape == 1 && core > 5.5 { if n >= 40 { 3 } else { 2 } } else if lot.shape == 3 && slim > 12.5 { if n >= 30 { 3 } else { 2 } } else { 0 };
    let steps = if lot.shape == 3 && up > 0 { (((slim - 9.0) / 2.6) as i32).clamp(1, 3).min((n - from) / (up * 2)) } else { 0 };
    let main = n - if lot.shape == 3 { steps * up } else { up };
    for (i, s) in ss.iter().enumerate() { let c = lay(s.l).0; shaft(&mut k, s, &c, z, from..main, 10 + i as i64) }
    let top = k.z(main);
    k.area(&ring, main - low);
    if lot.shape == 1 && up > 0 {
        // the corners end here and go on a step further in; the middle of each front goes straight up
        for s in &ss { piers(&mut k, s, &lay(s.l).0, [z, top]) }
        let (cx, cy, t) = (cx.1, cy.1, (slim * 0.045).clamp(0.95, 1.15));
        let plan = shouldered(r, cx, cy, t);
        let end = k.z(n);
        for (i, s) in ss.iter().enumerate() {
            let c = if i % 2 == 0 { cx } else { cy };
            for (a, b) in [(0.0, c), (s.l - c, s.l)] { let p = s.part(a, b); shoulder(&mut k, &p, top, 1.0); let cols: Vec<V2> = lay(s.l).0.iter().filter(|w| w[0] >= a && w[1] <= b).map(|w| [w[0] - a, w[1] - a]).collect(); if k.m.mid() { corner(&mut k, &p, &cols, [top, top + 0.75], a < 0.01) } }
        }
        for (x, y) in [(r[0], r[1]), (r[2] - cx, r[1]), (r[2] - cx, r[3] - cy), (r[0], r[3] - cy)] { deck(&mut k, [x, y, x + cx, y + cy], top) }
        for (i, s) in sides(&plan).iter().enumerate() {
            match i % 5 {
                // tall windows look out of the middle, a floor of plain ones under them where there is room
                0 => {
                    let c = if i % 2 == 0 { cx } else { cy };
                    let c: Vec<V2> = lay(s.l + 2.0 * c).0.iter().filter(|w| w[0] > c && w[1] < s.l + c).map(|w| [w[0] - c, w[1] - c]).collect();
                    let a = k.z(n - 2);
                    if up > 2 { let rows = k.rows(main, n - 2, 0.82, 2.74); grid(&mut k, s, &c, [top, a], &rows, 0) }
                    grid(&mut k, s, &c, [a, end], &[[a + 0.75, end - 0.50]], 2);
                    piers(&mut k, s, &c, [top, end + 0.80]);
                    speckle(&mut k, s, &c, [top, end], false, 60 + i as i64);
                }
                // the corner between two fronts: a window on each side of it
                j @ (2 | 3) => {
                    let c = if j == 2 { [0.45, s.l - 1.0] } else { [1.0, s.l - 0.45] };
                    let rows = k.rows(main, n, 0.82, 2.74);
                    grid(&mut k, s, if c[1] - c[0] > 0.8 { std::slice::from_ref(&c) } else { &[] }, [top, end], &rows, 0);
                    k.pier(s, if k.m.l == 2 { "WallF" } else { "Wall" }, if j == 3 { [s.u0(OUT), 0.9] } else { [s.l - 0.9, s.u1(OUT)] }, [0.0, OUT], [top, end + 0.80], true);
                }
                _ => k.quad(s, if k.m.l == 2 { "WallF" } else { "Wall" }, s.span(0.0), [top, end], 0.0),
            }
            shoulder(&mut k, s, end, 1.0);
        }
        deck(&mut k, grow(r, -t), end);
        for d in [[r[0] + cx, r[1], r[2] - cx, r[1] + t], [r[0] + cx, r[3] - t, r[2] - cx, r[3]], [r[0], r[1] + cy, r[0] + t, r[3] - cy], [r[2] - t, r[1] + cy, r[2], r[3] - cy]] { deck(&mut k, d, end) }
        k.info.area += (0..plan.len()).map(|i| { let (p, q) = (plan[i], plan[(i + 1) % plan.len()]); p[0] * q[1] - p[1] * q[0] }).sum::<f64>() / 2.0 * up as f64;
        // the crown: one narrow bay in from the fronts
        crown(&mut k, grow(r, -(t + 1.25)), end, high, None);
        return k.info;
    }
    if steps > 0 {
        for s in &ss { piers(&mut k, s, &lay(s.l).0, [z, top + 0.75]) }
        k.roof(&ring, top, 0.95, "Wall", "Cope", "Roof", true);
        let mut p = r;
        for i in 0..steps {
            p = grow(p, -1.3);
            let ring = block(p, 0.0);
            let (a, b) = (main + i * up, main + (i + 1) * up);
            let end = [k.z(a), k.z(b)];
            for (j, s) in sides(&ring).iter().enumerate() { let c = lay(s.l).0; walls(&mut k, s, &c, end, a..b, 20 + (4 * i) as i64 + j as i64); piers(&mut k, s, &c, [end[0], end[1] + if i + 1 < steps { 0.75 } else { 0.0 }]) }
            k.area(&ring, up);
            if i + 1 < steps { k.roof(&ring, end[1], 0.95, "Wall", "Cope", "Roof", true) }
        }
        let z = k.z(n);
        crown(&mut k, p, z, (high * 0.72).max(3.8), Some(()));
        return k.info;
    }
    // the shaft's own walls end in the slots
    for s in &ss { piers(&mut k, s, &lay(s.l).0, [z, top]) }
    crown(&mut k, r, top, (high * 0.80).max(3.8), Some(()));
    k.info
}
/// The windows of a wall `l` long, wide ones at its ends and narrow ones between, and how far in the pier beside a wide one begins.
fn lay(l: f64) -> (Vec<V2>, f64) {
    let mid = l - 2.0 * (END + WIDE + SIDE);
    if mid >= 1.9 {
        let n = round_even((mid + PIER) / (NARROW + PIER)).max(1.0);
        let b = (mid + PIER) / n;
        let u = END + WIDE + SIDE;
        let mut v = vec![[END, END + WIDE]];
        v.extend((0..n as usize).map(|i| { let a = u + b * i as f64; [a, a + b - PIER] }));
        v.push([l - END - WIDE, l - END]);
        return (v, END + WIDE + REST + OUT);
    }
    let e = END.min(l * 0.14);
    let two = (l - 2.0 * e - SIDE) / 2.0;
    if two > 3.9 { let w = (l - 2.0 * e - 2.0 * SIDE - 1.6) / 2.0; return (vec![[e, e + w], [l / 2.0 - 0.8, l / 2.0 + 0.8], [l - e - w, l - e]], l) }
    (vec![[e, e + two], [l - e - two, l - e]], l)
}
/// A rectangle whose fronts stand `t` out in the middle, from `cx` or `cy` beside each corner on. Five walls to a front: the middle,
/// the step back, the corner's two sides, the step out again.
fn shouldered(r: [f64; 4], cx: f64, cy: f64, t: f64) -> Vec<V2> {
    let [x0, y0, x1, y1] = r;
    vec![[x0 + cx, y0], [x1 - cx, y0], [x1 - cx, y0 + t], [x1 - t, y0 + t], [x1 - t, y0 + cy], [x1, y0 + cy], [x1, y1 - cy], [x1 - t, y1 - cy], [x1 - t, y1 - t], [x1 - cx, y1 - t], [x1 - cx, y1], [x0 + cx, y1], [x0 + cx, y1 - t], [x0 + t, y1 - t], [x0 + t, y1 - cy], [x0, y1 - cy], [x0, y0 + cy], [x0 + t, y0 + cy], [x0 + t, y0 + t], [x0 + cx, y0 + t]]
}
fn deck(k: &mut Kit, r: [f64; 4], z: f64) { let p = rect(r[0], r[1], r[2], r[3]); let q: Vec<V3> = p.iter().map(|p| at(*p, z)).collect(); k.m.poly_uv("Roof", &q, &p, [0.0; 2]) }
/// The parapet over one piece of wall.
fn shoulder(k: &mut Kit, s: &Side, z: f64, h: f64) {
    let t = 0.34;
    k.quad(s, "Wall", s.span(0.0), [z, z + h], 0.0);
    let (a, b) = (s.span(-t), [z, z + h]);
    k.m.quad("Wall", s.at(a[1], -t, b[0]), s.at(a[0], -t, b[0]), s.at(a[0], -t, b[1]), s.at(a[1], -t, b[1]));
    k.strip(s, "Cope", None, -t - 0.05, 0.06, z + h + k.m.pick(0.13, 0.13, 0.0), true);
    if k.m.mid() { k.quad(s, "Cope", s.span(0.06), [z + h - 0.02, z + h + 0.13], 0.06); let a = s.span(-t - 0.05); k.m.quad("Cope", s.at(a[1], -t - 0.05, z + h - 0.02), s.at(a[0], -t - 0.05, z + h - 0.02), s.at(a[0], -t - 0.05, z + h + 0.13), s.at(a[1], -t - 0.05, z + h + 0.13)) }
}
/// where the brick between the windows stands out
fn posts(s: &Side, cols: &[V2]) -> Vec<V2> {
    let n = cols.len();
    (0..=n).map(|i| [if i == 0 { s.u0(OUT) } else { cols[i - 1][1] + REST }, if i == n { s.u1(OUT) } else { cols[i][0] - REST }]).filter(|p| p[1] - p[0] > 0.12).collect()
}
fn piers(k: &mut Kit, s: &Side, cols: &[V2], z: V2) {
    let ps = posts(s, cols);
    for p in &ps {
        k.pier(s, if k.m.l == 2 { "WallF" } else { "Wall" }, *p, [0.0, OUT], z, true);
        // a second, slimmer one on the piers beside the wide windows
        let w = p[1] - p[0];
        if k.m.near() && s.street() && w > 0.8 && w < 1.0 && ps.len() > 4 { let c = (p[0] + p[1]) / 2.0; k.bx(s, "Wall", [c - 0.24, c + 0.24], [OUT, OUT + 0.09], z, "kb") }
    }
    // (from afar the piers are flat: the two at the ends keep a side, and all one top, or one sees past them)
    if k.m.l == 2 && ps.len() > 1 { k.cheeks(s, "WallF", [ps[0][1], ps[ps.len() - 1][0]], [0.0, OUT], z); k.strip(s, "WallF", None, 0.0, OUT, z[1], true) }
}
/// The piers of a shoulder: the one at the building's corner alone, the other one belongs to the wall that goes on.
fn corner(k: &mut Kit, s: &Side, cols: &[V2], z: V2, first: bool) {
    let u = match (cols.first(), first) { (Some(c), true) => [s.u0(OUT), c[0] - REST], (Some(c), false) => [c[1] + REST, s.u1(OUT)], _ => return };
    k.pier(s, "Wall", u, [0.0, OUT], z, true);
}
/// Windows in brick. `kind` 0: a floor's own; 2: two floors tall; 3: taller, with louvres in its foot.
fn grid(k: &mut Kit, s: &Side, cols: &[V2], z: V2, rows: &[V2], kind: u8) {
    let (near, street) = (k.m.near(), s.street());
    let tall = kind > 1 && !near;
    let win = Win { panes: Panes::Leaves(2), deep: 0.27, bar: if tall { 0.004 } else { 0.065 }, ..WIN };
    // (where nobody stands close a window has its uprights alone)
    let was = k.lean;
    if !street { k.lean = 2 }
    k.windows(s, &Grid { mat: "Wall", u: s.span(0.0), z, cols, rows, win: &win, apron: if kind == 0 { "Apron" } else { "" }, ..GRID });
    k.lean = was;
    // (further off a tall window keeps its bars as three thin ones, not one broad one across its middle)
    if let (true, Some(a), Some(b)) = (tall, cols.first(), cols.last()) {
        for r in rows { let low = if kind == 3 { r[0] + 2.7 } else { r[0] }; for y in [0.25, 0.5, 0.75] { let y = low + (r[1] - low) * y; k.quad(s, "Frame", [a[0], b[1]], [y - 0.09, y + 0.09], k.m.pick(0.0, -0.22, -0.05)) } }
    }
    if !near || !street { return }
    for r in rows { for c in cols {
        let w = c[1] - c[0];
        // the stone sill, and over the window a course of bricks on end
        k.quad(s, "Sill", [c[0] - 0.07, c[1] + 0.07], [r[0] - 0.11, r[0]], 0.03);
        k.quad(s, "Dark", [c[0] - 0.07, c[1] + 0.07], [r[1], r[1] + 0.22], 0.012);
        let f = -win.deep + 0.006;
        if w > 2.4 { for x in [0.25, 0.75] { let u = c[0] + w * x; k.quad(s, "Frame", [u - 0.03, u + 0.03], *r, f) } }
        if kind == 2 { let n = 4; for i in 1..n { let y = r[0] + (r[1] - r[0]) * i as f64 / n as f64; let t = if i == 2 { 0.08 } else { 0.035 }; k.quad(s, "Frame", *c, [y - t, y + t], f + 0.006) } }
    } }
}
/// Plain floors.
fn walls(k: &mut Kit, s: &Side, cols: &[V2], z: V2, f: Range<i32>, seed: i64) {
    let mut rows = k.rows(f.start, f.end, 0.82, 2.74);
    if let Some(r) = rows.first_mut() { r[0] = r[0].max(z[0] + 0.45) }
    grid(k, s, cols, z, &rows, 0);
    speckle(k, s, cols, z, true, seed);
}
/// The shaft: its floors, and half way up windows two floors tall, each in one opening with the louvres under it.
fn shaft(k: &mut Kit, s: &Side, cols: &[V2], z: f64, f: Range<i32>, seed: i64) {
    let n = f.end - f.start;
    let end = k.z(f.end);
    if n < 11 { return walls(k, s, cols, [z, end], f, seed) }
    let m = f.start + (n as f64 * 0.50).round() as i32 - 1;
    let (a, b, c) = (k.z(m) + 0.02, k.z(m + 1) + 0.02, k.z(m + 3) + 0.02);
    let (low, mid, high) = (a + 0.70, b + 0.12, c - 0.56);
    if k.m.l == 2 {
        // (from afar one wall, with the louvres in front of it)
        let rows = [k.rows(f.start, m, 0.82, 2.74), vec![[low, high]], k.rows(m + 3, f.end, 0.82, 2.74)].concat();
        grid(k, s, cols, [z, end], &rows, 0);
        if let (Some(a), Some(b)) = (cols.first(), cols.last()) { k.quad(s, "Vent", [a[0], b[1]], [low, mid], 0.01) }
        return;
    }
    walls(k, s, cols, [z, a], f.start..m, seed);
    grid(k, s, cols, [a, c], &[[low, high]], 3);
    for c in cols {
        k.quad(s, "Vent", *c, [low, mid], -0.17);
        k.strip(s, "Vent", Some(*c), -0.27, -0.17, mid, true);
        if !k.m.near() || !s.street() { continue }
        let n = ((mid - low) / 0.48) as usize;
        for i in 1..n { let y = low + (mid - low) * i as f64 / n as f64; k.quad(s, "Metal", *c, [y - 0.03, y + 0.03], -0.155) }
        // the window over them: one strong bar half way, a light one between
        for (y, t) in [(0.0, 0.09), (0.25, 0.035), (0.5, 0.08), (0.75, 0.035)] { let y = mid + (high - mid) * y; k.quad(s, "Frame", *c, [y - t, y + t], if t > 0.085 { -0.14 } else { -0.258 }) }
    }
    speckle(k, s, cols, [a, c], false, seed + 200);
    walls(k, s, cols, [c, end], m + 3..f.end, seed + 100);
}
/// The mottled brick of one wall: its piers, and with `under` what is between two windows over each other.
fn speckle(k: &mut Kit, s: &Side, cols: &[V2], z: V2, under: bool, seed: i64) {
    if !k.m.near() || !s.street() { return }
    let rows = ((z[1] - z[0]) / FL).round().max(1.0);
    let one = (z[1] - z[0]) / rows;
    let mut v = vec![];
    for i in 0..rows as usize {
        let y = z[0] + one * i as f64;
        for p in posts(s, cols) { v.push(([p[0].max(0.0), p[1].min(s.l)], [y, y + one], OUT)) }
        if under { for c in cols { v.push((*c, [y + 2.96, y + one + 0.60], 0.0)) } }
    }
    mottle(k, s, &v, seed);
}
/// Single bricks of two near tones, one or two courses high, many where one can walk up to them and fewer the higher up. (Drawn only
/// close up: from afar the wall is one colour. None is cut by the edge of its pier.)
fn mottle(k: &mut Kit, s: &Side, pieces: &[(V2, V2, f64)], seed: i64) {
    let mut r = Rand::new(8200 + seed);
    let few = [1.0, 0.7, 0.35][k.lean as usize];
    for (u, z, w) in pieces {
        let (u, z) = ([u[0] + 0.05, u[1] - 0.05], [z[0] + 0.02, z[1] - 0.02]);
        if u[1] - u[0] < 0.45 { continue }
        let many = few * (u[1] - u[0]) * (z[1] - z[0]) * (0.4 + 9.5 * (-z[0] / 11.0).exp());
        for _ in 0..many as usize + (r.random() < many.fract()) as usize {
            let (l, h) = (r.uniform(0.20, 0.34), 0.075);
            let x = r.uniform(u[0], u[1] - l);
            let y = z[0] + ((r.uniform(0.0, z[1] - z[0] - h)) / h).floor() * h;
            let (mat, o) = if r.random() < 0.55 { ("Dark", w + 0.008) } else { ("Light", w + 0.012) };
            let f = [s.at(x, o, y), s.at(x + l, o, y), s.at(x + l, o, y + h), s.at(x, o, y + h)];
            k.m.close_up(|m| m.poly(mat, &f));
        }
    }
}
/// The crown: a screen of brick on the walls `r`, `h` high over the roof at `z`, with upright slots between its piers. `whole`:
/// the walls under it go on into it, slots over windows.
fn crown(k: &mut Kit, r: [f64; 4], z: f64, h: f64, whole: Option<()>) {
    let ring = block(r, 0.0);
    let ss = sides(&ring);
    let up = 1.25;
    let top = z + h - up;
    let from = if whole.is_some() { 0.62 } else if h > 7.0 { 1.5 } else { 1.15 };
    for (i, s) in ss.iter().enumerate() {
        let cols: Vec<V2> = if whole.is_some() { lay(s.l).0.iter().flat_map(|c| if c[1] - c[0] > 2.2 && k.m.mid() { split(&[[c[0] + 0.15, c[1] - 0.15]], if c[1] - c[0] > 2.9 { 3 } else { 2 }, 0.42) } else { vec![[(c[0] + c[1]) / 2.0 - 0.52, (c[0] + c[1]) / 2.0 + 0.52]] }).collect() } else { spread(s.l, 0.60, 2.60, 1.30) };
        let rows = [[z + from, top - 0.30]];
        k.windows(s, &Grid { mat: "Wall", u: s.span(0.0), z: [z, top], cols: &cols, rows: &rows, win: &Win { panes: Panes::One, frame: "Louver", glass: "Louver", deep: 0.18, bar: 0.05, ..WIN }, ..GRID });
        // its piers, up to the coping
        let mut ps: Vec<V2> = if whole.is_some() { posts(s, &lay(s.l).0) } else { posts(s, &cols.iter().map(|c| [c[0] - 0.12, c[1] + 0.12]).collect::<Vec<_>>()) };
        if ps.is_empty() { ps.push(s.span(OUT)) }
        let last = ps.len() - 1;
        for (j, p) in ps.iter().enumerate() {
            if !k.m.mid() { k.quad(s, "WallF", *p, [z, z + h + 0.02], OUT); continue }
            // (as high as the parapet: from above the top is one straight line, not teeth; the one at a corner belongs to both walls)
            let hi = z + h + 0.05;
            k.pier(s, "Wall", *p, [0.0, OUT], [z, hi - 0.02], false);
            let e = |o: f64| [if j == 0 { if i % 2 == 1 { 0.0 } else { s.u0(OUT + o) } } else { p[0] - o }, if j == last { if i % 2 == 1 { s.l } else { s.u1(OUT + o) } } else { p[1] + o }];
            k.bx(s, "Cope", e(0.04), [0.0, OUT + 0.04], [hi - 0.07, hi + 0.084], if k.m.near() { "k" } else { "kb" });
        }
        if k.m.l == 2 { if last > 0 { k.cheeks(s, "WallF", [ps[0][1], ps[last][0]], [0.0, OUT], [z, z + h + 0.02]) } k.strip(s, "Cope", None, 0.0, OUT, z + h + 0.02, true) }
    }
    k.roof(&ring, top, up, "Wall", "Cope", "Roof", false);
    if let Some(t) = k.info.trays.last_mut() { let i = 0.15; *t = Tray { x0: t.x0 + i, y0: t.y0 + i, x1: t.x1 - i, y1: t.y1 - i, ..*t } }
    k.info.trays.retain(|t| t.x1 - t.x0 > 2.0 && t.y1 - t.y0 > 2.0);
    if k.info.trays.is_empty() { k.info.eaves = top }
}
/// The openings of the street: the wide ones of the corners, and those of the middle two and three together, the door in the
/// middle one.
fn doors(s: &Side) -> (Vec<V2>, usize) {
    let (c, _) = lay(s.l);
    if c.len() < 4 { let m = c.len() / 2; return (c, m) }
    let mid = &c[1..c.len() - 1];
    let n = mid.len();
    let one = if n % 2 == 1 { 3.min(n) } else { 2 };
    let (a, b) = ((n - one) / 2, (n + one) / 2);
    let mut v = vec![c[0]];
    let pairs = |v: &mut Vec<V2>, m: &[V2], flip: bool| { let odd = m.len() % 2; if odd == 1 && !flip { v.push(m[0]) } for p in m[if flip { 0 } else { odd }..].chunks_exact(2) { v.push([p[0][0], p[1][1]]) } if odd == 1 && flip { v.push(m[m.len() - 1]) } };
    pairs(&mut v, &mid[..a], false);
    let at = v.len();
    v.push([mid[a][0], mid[b - 1][1]]);
    pairs(&mut v, &mid[b..], true);
    v.push(c[c.len() - 1]);
    (v, at)
}
/// The street level, with the floors over it that belong to it. 1: the lobby of the house; 2: shops; 3: shops two floors tall.
/// Returns where the wall over it begins.
fn street(k: &mut Kit, ss: &[Side], ground: u8, base: i32) -> f64 {
    let top = k.z(base) - 0.10;
    let one = GH - 0.10;
    let two = ground == 3 && base > 1;
    for (i, s) in ss.iter().enumerate() {
        let u = s.span(0.0);
        let all = lay(s.l).0;
        let (cols, mid) = doors(s);
        let mid = if s.main() { mid } else { usize::MAX };
        if !s.street() {
            k.windows(s, &Grid { mat: "Wall", u, z: [0.0, one], cols: &all, rows: &[[1.3, 3.8]], win: &Win { panes: Panes::Leaves(2), deep: 0.22, ..WIN }, ..GRID });
            piers(k, s, &all, [0.0, top]);
        } else {
            let high = if two { k.z(2) - 0.85 } else { one - 0.75 };
            let mut holes: Vec<Hole> = cols.iter().enumerate().map(|(i, c)| hole(*c, if ground == 1 && i != mid { 0.75 } else { 0.0 }, if i == mid && two { one - 0.75 } else { high })).collect();
            // (over the door, where the shops go on up: a window of the same height)
            let over = if two && mid < cols.len() { Some(hole(cols[mid], one + 0.35, high)) } else { None };
            holes.extend(over);
            k.panel(s, "Wall", u, [0.0, if two { k.z(2) } else { one }], 0.0, &holes);
            if let Some(h) = over { holes.pop(); k.win(s, &h, 0.0, "Wall", &Win { panes: Panes::Leaves((h.w() / 1.3).round().clamp(1.0, 6.0) as u8), frame: "Metal", bar: 0.08, deep: 0.40, sill: "Stone", ..WIN }) }
            for (i, h) in holes.iter().enumerate() {
                let leaves = (h.w() / 1.3).round().clamp(1.0, 6.0) as u8;
                if i == mid {
                    let stone = h.w() > 2.0 && k.m.mid();
                    k.entrance(s, h, 0.0, if stone { "Stone" } else { "Wall" }, &Entry { frame: "Metal", stone: "Stone", cover: if ground == 1 { Cover::Cloth("Awning") } else { Cover::Metal("Metal") }, lamps: true, ..ENTRY });
                } else if ground == 1 { k.win(s, h, 0.0, "Wall", &Win { panes: Panes::Tee(leaves), frame: "Metal", bar: 0.08, deep: 0.40, sill: "Stone", glass: "Lobby", ..WIN }) }
                else {
                    let y = if two { 3.75 } else { h.z[1] };
                    k.shop(s, &hole(h.u, 0.0, y), 0.0, "Wall", &Shop { frame: "Metal", foot: "Foot", awning: if two { "" } else { "Awning" }, deep: 0.40, pane: 1.35, ..SHOP }, Some(if i % 2 == 0 { 0.22 } else { 0.78 }));
                    if two {
                        // the glass goes on over the board
                        k.quad(s, "Metal", h.u, [y - 0.02, y + 0.12], -0.30);
                        if k.m.mid() { k.cheeks(s, "Wall", h.u, [-0.45, 0.0], [y - 0.02, y + 0.12]) }
                        k.win(s, &hole(h.u, y + 0.10, h.z[1]), 0.0, "Wall", &Win { panes: Panes::Tee(leaves), frame: "Metal", bar: 0.08, deep: 0.40, ..WIN });
                    }
                }
                // the lintel: bricks on end over a line of stone
                if k.m.near() { k.quad(s, "Dark", [h.u[0] - 0.05, h.u[1] + 0.05], [h.z[1] + 0.02, h.z[1] + 0.36], 0.012) }
            }
            // the brick between them, on stone
            for (j, p) in posts(s, &cols).iter().enumerate() {
                if mid != usize::MAX && (j == mid || j == mid + 1) && k.m.near() { continue }
                k.pier(s, if k.m.l == 2 { "WallF" } else { "Wall" }, *p, [0.0, OUT], [k.m.pick(1.15, 1.15, 0.0), if two { k.z(2) - 0.20 } else { one }], false);
                let o = OUT + 0.06;
                let q = [if p[0] < 0.0 { s.u0(o) } else { p[0] - 0.05 }, if p[1] > s.l { s.u1(o) } else { p[1] + 0.05 }];
                if k.m.mid() { k.pier(s, "Foot", q, [0.0, o], [0.0, 1.15], true) }
            }
            if k.m.l == 2 { let p = posts(s, &cols); if p.len() > 1 { k.cheeks(s, "WallF", [p[0][1], p[p.len() - 1][0]], [0.0, OUT], [0.0, one]) } }
            if k.m.near() {
                let v: Vec<_> = posts(s, &cols).iter().enumerate().filter(|(j, _)| mid == usize::MAX || *j != mid && *j != mid + 1).map(|(_, p)| ([p[0].max(0.0), p[1].min(s.l)], [1.2, one - 0.4], OUT)).collect();
                mottle(k, s, &v, 40 + i as i64);
            }
        }
        // the floors over it that are its own: windows two floors tall, or the back's
        if base > 1 && !(two && s.street()) {
            let z = [one, top];
            if s.street() {
                grid(k, s, &all, z, &[[k.z(1) + 0.62, k.z(base) - 0.95]], 2);
                piers(k, s, &all, z);
                speckle(k, s, &all, z, false, 50 + i as i64);
            } else { let rows = k.rows(1, base, 0.82, 2.74); grid(k, s, &all, z, &rows, 0) }
        }
    }
    // the stone that closes the base
    if base == 3 { k.ledge(ss, "Stone", one - 0.12, 0.0, &[[0.24, OUT + 0.05]]); }
    k.ledge(ss, "Stone", top - 0.20, 0.0, &[[0.22, OUT + 0.06], [0.16, OUT + 0.18]])
}
