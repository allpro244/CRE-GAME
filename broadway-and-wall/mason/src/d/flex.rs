//! BRICK WAREHOUSE, after the warehouses of Long Island City, New York, 1930s to 1950s: broad brick bays between flat piers, a
//! strip of steel windows high in every floor, loading docks with roll-up doors under metal canopies, a metal band under
//! the roof. Shapes: the long block with a parapet that steps up to its middle; a row of low skylights from end to end of the
//! roof; offices at the street corner, in the same brick but with tall windows.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 5.5;
const FL: f64 = 4.2;
const BAY: f64 = 6.8;
const PIER: f64 = 0.80;
const RIB: f64 = 0.24;
/// the strip of windows over the docks, and in the floors above
const STRIP: V2 = [4.36, 5.22];
const HIGH: V2 = [1.35, 3.40];
/// a dock: the floor of the trucks, the head of its door
const DOCK: V2 = [1.15, 3.92];
/// the metal band under the roof, the parapet over it
const BAND: V2 = [-0.12, 0.42];
const TOP: f64 = 1.25;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (hw, hd, n) = (lot.w / 2.0 - 0.4, lot.d / 2.0 - 0.4, lot.floors as i32);
    let ring = block([-hw, -hd, hw, hd], 0.0);
    let ss = sides(&ring);
    let roof = k.z(n);
    for s in &ss { if s.street() { front(&mut k, s, lot, roof) } else { back(&mut k, s, roof) } }
    let top = k.steps(&ss, "Stone", roof + TOP - 0.24, 0.0, &[[0.10, 0.14], [0.22, 0.30]]);
    k.roof(&ring, roof, top - roof + 0.02, "Wall", "Stone", "Roof", lot.shape == 2);
    k.area(&ring, n);
    for s in ss.iter().filter(|s| s.street()) { parapet(&mut k, s, lot.shape, top) }
    if lot.shape == 2 { lanterns(&mut k, [-hw, -hd, hw, hd], roof) }
    k.info
}
/// The bays of a street front, between their piers. Beside an office corner (shape 3) at least one is left.
fn bays(s: &Side, shape: u8) -> Vec<V2> {
    let n = round_even((s.l - PIER) / BAY).max(if shape == 3 { 2.0 } else { 1.0 });
    let b = (s.l - PIER) / n;
    (0..n as usize).map(|i| [PIER + b * i as f64, b * (i + 1) as f64]).collect()
}
fn piers(s: &Side, shape: u8) -> Vec<V2> {
    let b = bays(s, shape);
    (0..=b.len()).map(|i| [if i == 0 { 0.0 } else { b[i - 1][1] }, if i == b.len() { s.l } else { b[i][0] }]).collect()
}
/// How many bays of a street the offices at the corner take (shape 3).
fn offices(s: &Side) -> usize { 1 + (bays(s, 3).len() >= 4) as usize }
/// A pier in front of a wall; one at a corner of the building goes round it.
fn rib(k: &mut Kit, s: &Side, mat: &str, u: V2, w: V2, z: V2) {
    let (l, r) = (u[0] < 0.01, u[1] > s.l - 0.01);
    if !l && !r { k.pier(s, mat, u, w, z, true); if !k.m.mid() { k.strip(s, mat, Some(u), w[0], w[1], z[1], true) } return }
    let past = [if l { s.u0(w[1]) } else { u[0] }, if r { s.u1(w[1]) } else { u[1] }];
    k.quad(s, mat, past, z, w[1]);
    k.strip(s, mat, Some(past), w[0], w[1], z[1], true);
    if !k.m.mid() { return }
    let q = |u: f64, o: f64, z: f64| s.at(u, o, z);
    if !r { k.m.quad(mat, q(u[1], w[1], z[0]), q(u[1], w[0], z[0]), q(u[1], w[0], z[1]), q(u[1], w[1], z[1])) }
    if !l { k.m.quad(mat, q(u[0], w[0], z[0]), q(u[0], w[1], z[0]), q(u[0], w[1], z[1]), q(u[0], w[0], z[1])) }
}
/// Steel windows as wide as a bay, in panes about half a metre wide.
fn steel(w: f64, up: u8) -> Win<'static> { Win { frame: "Steel", panes: Panes::Steel((w / 0.62).round().max(2.0) as u8, up), deep: 0.32, bar: 0.07, sill: "Stone", ..WIN } }
fn front(k: &mut Kit, s: &Side, lot: Lot, roof: f64) {
    // the bays with their numbers from the street corner
    let all = bays(s, lot.shape);
    let n = all.len();
    let b: Vec<(usize, V2)> = all.iter().enumerate().map(|(i, u)| (if s.main() { n - 1 - i } else { i }, *u)).collect();
    street(k, s, lot, &b);
    // the strip over the street level, and the floors above it: windows high in the wall, or the tall ones of the offices
    let tall = if lot.shape == 3 { offices(s) } else { 0 };
    let split = if tall == 0 { if s.main() { s.l } else { 0.0 } } else if s.main() { all[n - tall][0] - PIER / 2.0 } else { all[tall - 1][1] + PIER / 2.0 };
    for office in [false, true] {
        let u = if office == s.main() { [split, s.l] } else { [0.0, split] };
        if u[1] - u[0] < 0.1 { continue }
        let cols: Vec<V2> = b.iter().filter(|b| (b.0 < tall) == office).map(|(_, u)| [u[0] + 0.30, u[1] - 0.30]).collect();
        let w = cols[0][1] - cols[0][0];
        k.grid(s, &Grid { u, z: [STRIP[0] - 0.14, GH], cols: &cols, rows: &[STRIP], win: &steel(w, 2), ..GRID });
        let (rows, panes) = if office { (k.rows(1, k.n, 0.55, FL - 0.50), 6) } else { (k.rows(1, k.n, HIGH[0], HIGH[1]), 4) };
        if k.n > 1 { k.grid(s, &Grid { u, z: [GH, roof], cols: &cols, rows: &rows, win: &Win { over: Over::Lintel("Stone", 0.22), ..steel(w, panes) }, ..GRID }) }
    }
    for (i, p) in piers(s, lot.shape).into_iter().enumerate() {
        rib(k, s, "Wall", p, [0.0, RIB], [0.0, roof + TOP - 0.24]);
        // (its stone foot goes round it, a little wider than the bricks)
        let foot = [if p[0] < 0.01 { p[0] } else { p[0] - 0.03 }, if p[1] > s.l - 0.01 { p[1] } else { p[1] + 0.03 }];
        rib(k, s, "Base", foot, [0.0, RIB + 0.05], [0.0, 1.10]);
        // a rain pipe at every second pier
        if k.m.near() && i % 2 == 1 && p[1] < s.l - 0.01 { let c = (p[0] + p[1]) / 2.0; k.bx(s, "Iron", [c - 0.06, c + 0.06], [RIB, RIB + 0.12], [1.2, roof + 0.3], "kb"); k.bx(s, "Iron", [c - 0.16, c + 0.16], [RIB, RIB + 0.20], [roof + 0.3, roof + 0.62], "k") }
    }
    // the band: ribbed metal between the piers
    for (_, u) in &b {
        let z = [roof + BAND[0], roof + BAND[1]];
        k.bx(s, "Metal", *u, [0.0, 0.12], z, "klr");
        if k.m.near() { let q = ((u[1] - u[0]) / [0.5, 1.0, 2.0][k.lean as usize]).round(); for i in 1..q as usize { let x = u[0] + (u[1] - u[0]) * i as f64 / q; k.bx(s, "Metal", [x - 0.03, x + 0.03], [0.12, 0.17], z, "kb") } }
        k.bx(s, "Metal", *u, [0.0, 0.22], [z[1], z[1] + 0.10], "klr");
    }
}
/// The street level: docks with an office at the corner, showrooms, or offices with one gate.
fn street(k: &mut Kit, s: &Side, lot: Lot, b: &[(usize, V2)]) {
    let top = STRIP[0] - 0.14;
    let n = bays(s, lot.shape).len();
    let docks = |j: usize| lot.ground == 1 && s.main() && (j > 0 || n == 1);
    let tall = if lot.shape == 3 { offices(s) } else { 0 };
    let mut holes: Vec<(Hole, u8)> = vec![];
    for &(j, u) in b {
        let (a, e) = (u[0] + 0.15, u[1] - 0.15);
        let c = (a + e) / 2.0;
        let w = e - a;
        let offices = |v: &mut Vec<(Hole, u8)>| { let q = (w / 2.1).round().max(1.0); let one = w / q; for t in 0..q as usize { let m = a + one * (t as f64 + 0.5); v.push((hole([m - one / 2.0 + 0.2, m + one / 2.0 - 0.2], 1.15, 3.85), 3)) } };
        match lot.ground {
            // the offices at the corner of shape 3: glass from the pavement up, beside the way in
            _ if j < tall && !(s.main() && j == if lot.ground == 1 { 0 } else { (n - 1) / 2 }) => holes.push((hole([a, e], 0.0, 4.0), 4)),
            // docks two and two; at the corner the office, on the side street windows and a gate
            1 if docks(j) => {
                // (on a front of a single bay the way in stands beside the docks)
                let x = if n == 1 { holes.push((hole([a, a + 1.5], 0.0, 3.2), 0)); a + 2.0 } else { a };
                let m = (x + e) / 2.0;
                if e - x > 4.4 { for q in [[x, m - 0.225], [m + 0.225, e]] { holes.push((hole(q, DOCK[0], DOCK[1]), 1)) } } else { holes.push((hole([x, e], DOCK[0], DOCK[1]), 1)) }
            }
            1 if j > 0 && j % 3 == 2 => holes.push((hole([c - (w * 0.4).min(2.1), c + (w * 0.4).min(2.1)], 0.0, 3.95), 2)),
            2 => holes.push((hole([a, e], 0.0, 4.0), 4)),
            3 if s.main() && j == n - 1 && n > 1 => holes.push((hole([c - (w * 0.4).min(2.1), c + (w * 0.4).min(2.1)], 0.0, 3.95), 2)),
            _ => {
                // the door of the offices: at the corner of the main front, or in the middle of it
                if s.main() && j == if lot.ground == 1 { 0 } else { (n - 1) / 2 } { let d = 1.9f64.min(w * 0.4); holes.push((hole([a, a + d], 0.0, 3.2), 0)); let r = [a + d + 0.55, e]; if r[1] - r[0] > 0.8 { holes.push((hole(r, 1.15, 3.85), 3)) } }
                else { offices(&mut holes) }
            }
        }
    }
    let only: Vec<Hole> = holes.iter().map(|h| h.0).collect();
    k.panel(s, "Wall", s.span(0.0), [0.0, top], 0.0, &only);
    // the plinth between the doors
    for &(j, u) in b {
        let mut x = u[0];
        for h in only.iter().filter(|h| h.z[0] < 0.1 && h.u[0] >= u[0] - 1e-6 && h.u[1] <= u[1] + 1e-6) { k.bx(s, "Base", [x, h.u[0]], [0.0, 0.06], [0.0, 1.10], "k"); x = h.u[1] }
        if u[1] - x > 0.05 { k.bx(s, "Base", [x, u[1]], [0.0, if docks(j) { 0.16 } else { 0.06 }], [0.0, 1.10], "k") }
    }
    let shop = Shop { frame: "Frame", foot: "Base", deep: 0.28, pane: 1.35, ..SHOP };
    for (i, (h, kind)) in holes.iter().enumerate() {
        match kind {
            0 => { let at = k.info.doors.len(); k.entrance(s, h, 0.0, "Wall", &Entry { wide: h.w(), stone: "Stone", cover: Cover::Metal("Metal"), lamps: true, ..ENTRY }); first(k, at) }
            1 => dock(k, s, h),
            2 => gate(k, s, h),
            3 => k.win(s, h, 0.0, "Wall", &Win { over: Over::Lintel("Stone", 0.20), ..steel(h.w(), 5) }),
            _ => { k.shop(s, h, 0.0, "Wall", &shop, Some(if i % 2 == 0 { 0.8 } else { 0.2 })); k.marquee(s, [h.u[0] - 0.05, h.u[1] + 0.05], 0.0, 4.02, 1.05, 0.16, "Metal") }
        }
    }
    // the canopy over each bay of docks
    for &(j, u) in b { if docks(j) { canopy(k, s, [u[0] + if n == 1 { 1.95 } else { 0.04 }, u[1] - 0.04]) } }
}
/// The way in to the floors above is the building's first door, whatever was drawn before it.
fn first(k: &mut Kit, at: usize) { if at < k.info.doors.len() { k.info.doors[..=at].rotate_right(1) } }
/// A shutter in a hole: slats, guides, the drum over it.
fn shutter(k: &mut Kit, s: &Side, h: &Hole, back: f64) {
    let ([a, b], [z0, z1]) = (h.u, h.z);
    let q = |u: f64, o: f64, z: f64| s.at(u, o, z);
    let past = if k.m.mid() { 0.0 } else { -back };
    k.quad(s, "Door", [a - past, b + past], [z0 - past, z1 + past], back);
    if !k.m.mid() { return }
    k.m.quad("Wall", q(a, 0.0, z0), q(a, back, z0), q(a, back, z1), q(a, 0.0, z1));
    k.m.quad("Wall", q(b, back, z0), q(b, 0.0, z0), q(b, 0.0, z1), q(b, back, z1));
    k.m.quad("Wall", q(a, back, z1), q(b, back, z1), q(b, 0.0, z1), q(a, 0.0, z1));
    if z0 > 0.1 { k.m.quad("Base", q(a, 0.0, z0), q(b, 0.0, z0), q(b, back, z0), q(a, back, z0)) }
    if !k.m.near() { return }
    let n = ((z1 - z0) / 0.42).round() as usize;
    for i in 1..n { let z = z0 + (z1 - z0) * i as f64 / n as f64; k.quad(s, "Slat", [a + 0.08, b - 0.08], [z - 0.025, z + 0.025], back + 0.015) }
    for u in [a + 0.05, b - 0.05] { k.bx(s, "Iron", [u - 0.05, u + 0.05], [back, back + 0.09], [z0, z1], "kbt") }
}
/// A dock: its door at the height of a truck's floor, the plate before it, rubber bumpers under it.
fn dock(k: &mut Kit, s: &Side, h: &Hole) {
    shutter(k, s, h, -0.30);
    k.info.doors.push(s.p(h.mid(), 0.0));
    if !k.m.near() { return }
    k.bx(s, "Iron", [h.mid() - 1.0, h.mid() + 1.0], [0.0, 0.34], [DOCK[0] - 0.07, DOCK[0]], "k");
    for e in [-1.0, 1.0] { let c = h.mid() + e * (h.w() / 2.0 - 0.14); k.bx(s, "Rubber", [c - 0.14, c + 0.14], [0.0, 0.36], [0.50, 1.02], "k") }
    // a lamp over the door
    let c = h.mid();
    k.bx(s, "Glow", [c - 0.14, c + 0.14], [0.02, 0.14], [DOCK[1] + 0.03, DOCK[1] + 0.13], "k");
}
fn gate(k: &mut Kit, s: &Side, h: &Hole) {
    shutter(k, s, h, -0.30);
    k.info.doors.push(s.p(h.mid(), 0.0));
    k.bx(s, "Iron", [h.u[0] - 0.12, h.u[1] + 0.12], [0.0, 0.10], [h.z[1], h.z[1] + 0.20], "k");
    if k.m.near() { for u in [h.u[0] - 0.18, h.u[1] + 0.18] { k.bx(s, "Iron", [u - 0.09, u + 0.09], [0.32, 0.50], [0.0, 0.95], "b") } }
}
/// A sloping sheet of ribbed metal on brackets, over a pair of docks.
fn canopy(k: &mut Kit, s: &Side, u: V2) {
    let (z, out, down) = (4.26, 1.75, 0.34);
    let (o, y) = (out, z - down);
    let q = |u: f64, o: f64, z: f64| s.at(u, o, z);
    k.m.quad("Metal", q(u[0], o, y), q(u[1], o, y), q(u[1], 0.0, z), q(u[0], 0.0, z));
    k.quad(s, "Metal", u, [y - 0.22, y], o);
    if !k.m.mid() { return }
    k.m.quad("Metal", q(u[0], 0.0, z - 0.06), q(u[1], 0.0, z - 0.06), q(u[1], o - 0.02, y - 0.06), q(u[0], o - 0.02, y - 0.06));
    k.m.quad("Metal", q(u[1], o - 0.02, y - 0.22), q(u[0], o - 0.02, y - 0.22), q(u[0], o - 0.02, y), q(u[1], o - 0.02, y));
    k.m.poly("Metal", &[q(u[0], 0.0, z - 0.22), q(u[0], o, y - 0.22), q(u[0], o, y), q(u[0], 0.0, z)]);
    k.m.poly("Metal", &[q(u[1], o, y - 0.22), q(u[1], 0.0, z - 0.22), q(u[1], 0.0, z), q(u[1], o, y)]);
    if !k.m.near() { return }
    let n = ((u[1] - u[0]) / [0.55, 1.1, 2.2][k.lean as usize]).round() as usize;
    for i in 1..n { let x = u[0] + (u[1] - u[0]) * i as f64 / n as f64; k.m.quad("Seam", q(x - 0.03, o, y + 0.02), q(x + 0.03, o, y + 0.02), q(x + 0.03, 0.0, z + 0.02), q(x - 0.03, 0.0, z + 0.02)) }
}
fn back(k: &mut Kit, s: &Side, roof: f64) {
    let n = k.n;
    let cols = spread(s.l, 1.2, 5.4, 3.1);
    let mut rows = vec![[3.5, 4.95]];
    rows.extend(k.rows(1, n, HIGH[0], HIGH[1]));
    k.grid(s, &Grid { mat: "Rear", u: s.span(0.0), z: [0.0, roof], cols: &cols, rows: &rows, win: &steel(cols[0][1] - cols[0][0], 3), ..GRID });
    for u in [[0.0, PIER], [s.l - PIER, s.l]] { rib(k, s, "Wall", u, [0.0, RIB], [0.0, roof + TOP - 0.24]); rib(k, s, "Base", u, [RIB, RIB + 0.05], [0.0, 1.10]) }
}
/// A piece of parapet that stands higher, with its coping.
fn rise(k: &mut Kit, s: &Side, u: V2, z: f64, h: f64) {
    k.bx(s, "Wall", u, [-0.38, 0.09], [z, z + h], "b");
    k.bx(s, "Stone", [u[0] - 0.08, u[1] + 0.08], [-0.46, 0.17], [z + h, z + h + 0.16], "");
}
/// A block on the parapet over a pier. On the street corner one square block serves both sides.
fn cap(k: &mut Kit, s: &Side, u: V2, z: f64) {
    if u[0] < 0.01 && !s.main() { return }
    let end = s.main() && u[1] > s.l - 0.01;
    let (u, w) = if end { ([u[0] + 0.02, s.l + 0.09], [-PIER + 0.02, 0.09]) } else { ([u[0] + 0.02, u[1] - 0.02], [-0.38, 0.09]) };
    k.bx(s, "Wall", u, w, [z, z + 0.30], "b");
    k.bx(s, "Stone", [u[0] - 0.08, u[1] + 0.08], [w[0] - 0.08, w[1] + 0.08], [z + 0.30, z + 0.46], "");
}
/// The parapet: stone blocks on the piers; in shape 1 it steps up to the middle, on a long front to its ends too.
fn parapet(k: &mut Kit, s: &Side, shape: u8, top: f64) {
    let (b, p) = (bays(s, shape), piers(s, shape));
    let n = b.len();
    let level = |i: usize| -> i32 {
        if shape != 1 || n < 3 { return 0 }
        let d = (i as f64 - (n - 1) as f64 / 2.0).abs();
        if d < 0.8 { 2 } else if d < 1.8 && n > 4 { 1 } else if n >= 9 && (i == 0 || i == n - 1) { 1 } else { 0 }
    };
    for (i, u) in b.iter().enumerate() {
        let l = level(i);
        if l > 0 { rise(k, s, [if i == 0 { 0.0 } else { u[0] - PIER / 2.0 }, if i == n - 1 { s.l } else { u[1] + PIER / 2.0 }], top, 0.68 * l as f64) }
        // a stone tablet in the middle bay
        if l == 2 && n % 2 == 1 { let c = (u[0] + u[1]) / 2.0; if k.m.mid() { k.bx(s, "Stone", [c - 1.1, c + 1.1], [0.09, 0.15], [top + 0.28, top + 1.02], "k") } }
    }
    for (i, u) in p.iter().enumerate() {
        let l = if i > 0 { level(i - 1) } else { 0 }.max(if i < n { level(i) } else { 0 });
        if l == 0 { cap(k, s, *u, top) }
    }
}
/// A row of low skylights across the building, behind its parapet, evenly from end to end of the roof: a metal foot, upright
/// steel windows, a metal roof that is almost flat.
fn lanterns(k: &mut Kit, r: [f64; 4], z: f64) {
    let (w, d) = (r[2] - r[0], r[3] - r[1]);
    let along = w >= d;
    let (l, deep) = if along { (w, d) } else { (d, w) };
    let past = (deep * 0.12).clamp(1.2, 2.6);
    let n = ((l - 2.0 * past) / 7.2).round().max(1.0);
    let one = (l - 2.0 * past) / n;
    let (wide, h) = ((one * 0.46).min(3.2), deep / 2.0 - past);
    let (z0, z1, ridge) = (z + 0.40, z + 1.30, z + 1.46 + wide * 0.05);
    for i in 0..n as usize {
        // counted from the street corner, `t` along the building
        let t = past + one * (i as f64 + 0.5);
        let q = if along { [r[2] - t - wide / 2.0, -h, r[2] - t + wide / 2.0, h] } else { [-h, r[1] + t - wide / 2.0, h, r[1] + t + wide / 2.0] };
        for s in &sides(&rect(q[0], q[1], q[2], q[3])) {
            let end = (s.o[0].abs() > 0.5) != along;
            k.quad(s, "Metal", s.span(0.0), [z, z0], 0.0);
            let c = (s.l / [1.7, 2.6, 5.0][k.lean as usize]).round().max(1.0);
            k.grid(s, &Grid { mat: "Metal", u: s.span(0.0), z: [z0, z1], cols: &spread(s.l, 0.06, (s.l - 0.12) / c, (s.l - 0.12) / c - 0.10), rows: &[[z0 + 0.06, z1 - 0.06]], win: &Win { panes: Panes::Leaves(3), deep: 0.06, frame: "Metal", bar: 0.05, ..WIN }, ..GRID });
            // the eaves, then the gable end or a slope of seamed metal
            k.quad(s, "Metal", s.span(0.18), [z1 - 0.06, z1 + 0.14], 0.18);
            k.strip(s, "Metal", None, 0.0, 0.18, z1 - 0.06, false);
            let (a, b) = (s.at(s.u0(0.18), 0.18, z1 + 0.14), s.at(s.u1(0.18), 0.18, z1 + 0.14));
            if end { k.m.poly("Metal", &[a, b, s.at(s.l / 2.0, 0.18, ridge)]); continue }
            let (e, f) = (s.at(s.l + 0.18, -wide / 2.0, ridge), s.at(-0.18, -wide / 2.0, ridge));
            k.m.quad("Deck", a, b, e, f);
            if k.m.near() { for j in 1..c as usize { let u = s.l * j as f64 / c; k.m.quad("Seam", s.at(u - 0.04, 0.18, z1 + 0.16), s.at(u + 0.04, 0.18, z1 + 0.16), s.at(u + 0.04, -wide / 2.0, ridge + 0.02), s.at(u - 0.04, -wide / 2.0, ridge + 0.02)) } }
        }
    }
    k.info.eaves = z;
}
