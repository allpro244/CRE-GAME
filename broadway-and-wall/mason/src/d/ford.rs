//! GRANITE AND STEEL OFFICE, after the Ford Foundation Building, East 42nd Street, New York, 1967: broad piers of brown
//! granite from the ground to the roof, and between them girders of rusted steel with glass set well back. Shapes: two deep
//! floors under the roof; a set-back top; an open street corner, where glass and girders turn it without a pier.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.4;
const FL: f64 = 3.8;
/// from one granite pier to the next, and how wide a pier is
const PITCH: f64 = 8.4;
const PIER: f64 = 1.45;

/// The plan of a block's fronts: how wide its corner piers are, how far back the glass stands, how much of the street corner is glass.
#[derive(Clone, Copy)]
struct Plan { end: f64, deep: f64, court: f64 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.30, lot.d / 2.0 - 0.30, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let q = [-hw, -hd, hw, hd];
    let end = cl(slim * 0.095, 0.72, 2.3);
    let court = if lot.shape == 3 && slim > 11.0 { cl(slim * 0.34, 4.0, 9.5) } else { 0.0 };
    let p = Plan { end, deep: cl(slim * 0.045, 0.45, 0.95), court };
    let up = if lot.shape == 2 && n >= 5 && slim > 9.0 { if n >= 14 { 2 } else { 1 } } else { 0 };
    let main = n - up;
    let base = if main >= 7 { 2 } else { 1 };
    k.foot(base);
    let ring = block(q, 0.0);
    let ss = sides(&ring);
    foot(&mut k, &ss, &p, lot.ground, base);
    // the deep floors under the roof
    let high = if lot.shape == 2 { 0 } else if main - base >= 4 { 2 } else if main - base >= 2 { 1 } else { 0 };
    let from = k.z(base);
    for s in &ss { front(&mut k, s, &p, from, base..main - high, p.deep, false) }
    if high > 0 { let z = k.z(main - high); for s in &ss { front(&mut k, s, &p, z, main - high..main, end.min(2.0), true) } }
    crown(&mut k, &ring, &ss, main, up == 0);
    k.area(&ring, main);
    if up > 0 {
        let i = (slim * 0.11).clamp(1.5, 3.2);
        let ring = block(grow(q, -i), 0.0);
        let ss = sides(&ring);
        let p = Plan { end: end * 0.8, deep: p.deep * 0.7, court: 0.0 };
        let z = k.z(main);
        for s in &ss { front(&mut k, s, &p, z, main..n, p.deep, false) }
        crown(&mut k, &ring, &ss, n, true);
        k.area(&ring, up);
    }
    k.info
}
/// The bays of steel and glass between the piers of a front (and the glass of the court, where there is one, apart).
fn bays(s: &Side, p: &Plan) -> Vec<V2> {
    let (a, b) = if p.court > 0.0 && s.street() { if s.main() { (p.end, s.l - p.court - PIER) } else { (p.court + PIER, s.l - p.end) } } else { (p.end, s.l - p.end) };
    if b - a < 1.6 { return vec![] }
    let n = round_even((b - a + PIER) / PITCH).max(1.0) as usize;
    let one = (b - a + PIER) / n as f64;
    (0..n).map(|i| [a + one * i as f64, a + one * (i + 1) as f64 - PIER]).collect()
}
fn court(s: &Side, p: &Plan, w: f64) -> Option<V2> { if p.court <= 0.0 || !s.street() { None } else if s.main() { Some([s.l - p.court, s.u1(-w)]) } else { Some([s.u0(-w), p.court]) } }
fn posts(u: V2) -> Vec<V2> { split(&[[u[0] + 0.08, u[1] - 0.08]], ((u[1] - u[0]) / 1.55).round().max(1.0) as usize, 0.13) }

/// Some floors of a wall: piers of granite, and glass `deep` behind them under girders of steel.
fn front(k: &mut Kit, s: &Side, p: &Plan, z0: f64, f: Range<i32>, deep: f64, high: bool) {
    let z = [z0, k.z(f.end)];
    let rows = k.rows(f.start, f.end, 0.62, 3.22);
    if !s.street() {
        // the back: granite with plain windows in the same bays
        let cols: Vec<V2> = bays(s, p).iter().flat_map(|b| split(&[[b[0] + 0.3, b[1] - 0.3]], ((b[1] - b[0]) / 2.9).round().max(1.0) as usize, 1.1)).collect();
        k.windows(s, &Grid { u: s.span(0.0), z, cols: &cols, rows: &rows, win: &Win { panes: Panes::Part(0.5), frame: "Steel", deep: 0.28, ..WIN }, ..GRID });
        return;
    }
    let open: Vec<(V2, f64)> = bays(s, p).into_iter().map(|b| (b, deep)).collect();
    let glass = court(s, p, p.deep);
    // the granite
    let mut x = s.u0(0.0);
    if glass.is_some() && !s.main() { x = p.court }
    let stop = if glass.is_some() && s.main() { s.l - p.court } else { s.u1(0.0) };
    for u in open.iter().map(|o| o.0).chain([[stop, stop]]) { k.quad(s, "Wall", [x, u[0]], z, 0.0); x = u[1] }
    for (u, d) in &open {
        k.cheeks(s, "Wall", *u, [-d, 0.0], z);
        let win = Win { panes: Panes::One, frame: "Steel", deep: 0.10, bar: 0.06, ..WIN };
        k.windows(s, &Grid { mat: "Steel", u: *u, z, w: -d, cols: &posts(*u), rows: &rows, win: &win, ..GRID });
        // the floor of the recess, and the granite over it
        k.strip(s, "Steel", Some(*u), -d, 0.0, z[0], true);
        k.strip(s, "Wall", Some(*u), -d, 0.0, z[1], false);
        for g in f.clone() { girder(k, s, *u, k.z(g), if high { [-d, -d + 0.45] } else { [-d, -d * 0.35] }) }
        if high {
            // a terrace behind a girder and a rail
            girder(k, s, *u, z[0] + 0.05, [-0.5, -0.12]);
            if k.m.near() { k.rail(&[s.at(u[0], -0.3, z[0] + 0.55), s.at(u[1], -0.3, z[0] + 0.55)], 0.6, "Steel") }
        }
    }
    if let Some(u) = glass { no_pier(k, s, u, z, p.deep, &rows, &f.clone().map(|g| k.z(g)).collect::<Vec<_>>()) }
}
/// A steel girder: a web between two flanges, with stiffeners.
fn girder(k: &mut Kit, s: &Side, u: V2, z: f64, w: V2) {
    let (a, b) = (z - 0.42, z + 0.52);
    if !k.m.near() { k.bx(s, "Steel", u, w, [a, b], "klr"); return }
    k.bx(s, "Steel", u, [w[0], w[1] - 0.12], [a, b], "klrtb");
    k.bx(s, "Steel", u, [w[0], w[1]], [a, a + 0.09], "klr");
    k.bx(s, "Steel", u, [w[0], w[1]], [b - 0.09, b], "klr");
    if k.lean == 0 { let n = ((u[1] - u[0]) / 1.55).round() as usize; for i in 1..n { let c = u[0] + (u[1] - u[0]) * i as f64 / n as f64; k.bx(s, "Steel", [c - 0.03, c + 0.03], [w[1] - 0.12, w[1] - 0.02], [a + 0.09, b - 0.09], "ktb") } }
}
/// The open corner: the same glass and girders, round the street corner without a pier.
fn no_pier(k: &mut Kit, s: &Side, u: V2, z: V2, deep: f64, rows: &[V2], floors: &[f64]) {
    let main = s.main();
    let n = ((u[1] - u[0]) / 1.55).round().max(1.0) as usize;
    let e = if main { [u[0] + 0.08, u[1] - 0.13] } else { [u[0] + 0.13, u[1] - 0.08] };
    k.windows(s, &Grid { mat: "Steel", u, z, w: -deep, cols: &split(&[e], n, 0.13), rows, win: &Win { panes: Panes::One, frame: "Steel", deep: 0.10, bar: 0.06, ..WIN }, ..GRID });
    k.cheek(s, "Wall", if main { u[0] } else { u[1] }, deep, z, main);
    let end = if main { [u[0], s.l] } else { [0.0, u[1]] };
    k.strip(s, "Wall", Some(end), -deep, 0.0, z[1], false);
    k.strip(s, "Steel", Some(end), -deep, 0.0, z[0], true);
    // (a girder ends where that of the next wall begins)
    let w = -deep * 0.35;
    for y in floors { let g = if main { [u[0], s.u1(w)] } else { [s.u0(w), u[1]] }; girder(k, s, g, *y, [-deep, w]) }
}
/// The top: a broad band of granite, all round.
fn crown(k: &mut Kit, ring: &[V2], ss: &[Side], f: i32, last: bool) {
    let z = k.z(f);
    let h = if last { 1.55 } else { 1.05 };
    for s in ss { k.quad(s, "Wall", s.span(0.03), [z - 0.42, z + 0.01], 0.03); k.strip(s, "Wall", None, -0.02, 0.03, z - 0.42, false) }
    k.roof(ring, z, h, "Wall", "Cap", "Roof", !last);
    if k.m.mid() && last { for s in ss.iter().filter(|s| s.street()) { k.quad(s, "Steel", s.span(0.05), [z + 0.02, z + 0.24], 0.05); k.strip(s, "Steel", None, 0.0, 0.05, z + 0.24, true) } }
}
/// The street floors between the same piers. 1: a lobby as tall as they are; 2: shops; 3: a walk behind the piers.
fn foot(k: &mut Kit, ss: &[Side], p: &Plan, ground: u8, base: i32) {
    let top = k.z(base);
    let y = if ground == 2 { GH } else { top };
    let deep = if ground == 3 { p.end.min(2.3) } else { p.deep };
    for s in ss {
        if !s.street() {
            let cols: Vec<V2> = bays(s, p).iter().map(|b| { let c = (b[0] + b[1]) / 2.0; [c - 0.9, c + 0.9] }).collect();
            k.windows(s, &Grid { u: s.span(0.0), z: [0.0, top], cols: &cols, rows: &[vec![[1.4, 4.0]], k.rows(1, base, 0.62, 3.22)].concat(), win: &Win { panes: Panes::Leaves(2), frame: "Steel", deep: 0.28, ..WIN }, ..GRID });
            continue;
        }
        let b = bays(s, p);
        let mid = if s.main() { b.len() / 2 } else { usize::MAX };
        let glass = court(s, p, p.deep);
        let mut x = if glass.is_some() && !s.main() { p.court } else { s.u0(0.0) };
        let stop = if glass.is_some() && s.main() { s.l - p.court } else { s.u1(0.0) };
        for u in b.iter().copied().chain([[stop, stop]]) {
            k.quad(s, "Wall", [x, u[0]], [0.0, top], 0.0);
            if k.m.near() { k.quad(s, "Foot", [x - if x > 0.1 && x > p.court { 0.02 } else { 0.0 }, u[0]], [0.0, 0.5], 0.02) }
            x = u[1];
        }
        for (i, u) in b.iter().enumerate() {
            k.cheeks(s, "Wall", *u, [-deep, 0.0], [0.0, top]);
            k.strip(s, "Wall", Some(*u), -deep, 0.0, top, false);
            let w = -deep;
            if ground == 2 && base > 1 { k.windows(s, &Grid { mat: "Steel", u: *u, z: [GH, top], w, cols: &posts(*u), rows: &k.rows(1, base, 0.62, 3.22), win: &Win { panes: Panes::One, frame: "Steel", deep: 0.10, bar: 0.06, ..WIN }, ..GRID }) }
            let c = (u[0] + u[1]) / 2.0;
            let half = ((u[1] - u[0]) / 2.0 - 0.1).min(1.7);
            if ground == 2 {
                // two shops to a bay, the door of the house between them in the middle one
                let row: Vec<V2> = if i == mid { if u[1] - u[0] > 5.6 { vec![[u[0] + 0.1, c - half - 0.2], [c + half + 0.2, u[1] - 0.1]] } else { vec![] } } else if u[1] - u[0] > 5.0 { vec![[u[0] + 0.1, c - 0.15], [c + 0.15, u[1] - 0.1]] } else { vec![[u[0] + 0.1, u[1] - 0.1]] };
                let mut h: Vec<Hole> = row.iter().map(|r| hole(*r, 0.0, y - 0.75)).collect();
                if i == mid { h.push(hole([c - half, c + half], 0.0, y - 0.95)) }
                k.panel(s, "Steel", *u, [0.0, y], w + 0.25, &h);
                k.strip(s, "Steel", Some(*u), w, w + 0.25, y, true);
                for (j, h) in h.iter().enumerate() { if j < row.len() { k.shop(s, h, w + 0.25, "Steel", &Shop { frame: "Steel", foot: "Foot", awning: "Awning", deep: 0.22, pane: 1.4, ..SHOP }, Some(if (i + j) % 2 == 0 { 0.2 } else { 0.8 })) } else { k.entrance(s, h, w + 0.25, "Steel", &Entry { frame: "Steel", lamps: false, ..ENTRY }) } }
            } else {
                // glass from the pavement to the girders
                let cols = posts(*u);
                let rows = if base > 1 { vec![[0.12, 3.0], [3.12, GH - 0.10], [GH + 0.55, top - 0.45]] } else { vec![[0.12, 3.0], [3.12, y - 0.45]] };
                let door = i == mid;
                let g = Grid { mat: "Steel", z: [0.0, top], w, rows: &rows, win: &Win { panes: Panes::One, frame: "Steel", glass: "Lobby", deep: 0.10, bar: 0.06, ..WIN }, ..GRID };
                if door {
                    let (l, r): (Vec<V2>, Vec<V2>) = (cols.iter().copied().filter(|q| q[1] < c - half).collect(), cols.iter().copied().filter(|q| q[0] > c + half).collect());
                    k.windows(s, &Grid { u: [u[0], c - half], cols: &l, ..g });
                    k.windows(s, &Grid { u: [c + half, u[1]], cols: &r, ..g });
                    let mut h = vec![hole([c - half + 0.1, c + half - 0.1], 0.0, 4.4)];
                    if base > 1 { h.push(hole([c - half + 0.1, c + half - 0.1], GH + 0.55, top - 0.45)); k.win(s, &h[1], w, "Steel", &Win { panes: Panes::Leaves(2), frame: "Steel", glass: "Lobby", deep: 0.10, bar: 0.10, ..WIN }) }
                    k.panel(s, "Steel", [c - half, c + half], [0.0, top], w, &h);
                    if !k.m.near() { k.cheeks(s, "Steel", h[0].u, [w - 0.3, w], h[0].z) }
                    k.entrance(s, &hole([c - half + 0.1, c + half - 0.1], 0.0, 4.4), w, "Steel", &Entry { frame: "Steel", lamps: false, ..ENTRY });
                    if deep < 1.4 { k.marquee(s, [c - half, c + half], w, 3.3, 1.5 + deep, 0.24, "Steel") }
                } else { k.windows(s, &Grid { u: *u, cols: &cols, ..g }); if ground == 3 { k.info.doors.push(s.p(c, 0.0)) } }
            }
            if base > 1 { girder(k, s, *u, GH, [w, w + (deep * 0.65).min(0.62)]) }
        }
        if let Some(u) = glass { let rows = if base > 1 { vec![[0.15, 2.9], [3.05, GH - 0.45], [GH + 0.55, top - 0.45]] } else { vec![[0.15, 2.9], [3.05, top - 0.45]] }; no_pier(k, s, u, [0.0, top], p.deep, &rows, &[GH][..(base > 1) as usize]) }
    }
}
