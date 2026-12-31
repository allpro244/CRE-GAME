//! CONCRETE GRID, after Kips Bay Towers, New York, 1963: fair-faced concrete, every window in a deep cell of its own between
//! piers with slanted sides, the whole on a colonnade; over the last row an attic of low cells under a plain band. Shapes:
//! the pure grid; a set-back top; solid ends that hold the grid between them.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.5;
const FL: f64 = 3.3;
/// a cell from the floor: its sill and its head; the pier between two, and how far the piers stand out in front of the sills
const LOW: f64 = 0.45;
const HIGH: f64 = 2.86;
const PIER: f64 = 0.46;
const FIN: f64 = 0.36;
const PAVE: f64 = 0.04;
const CELL: Win = Win { panes: Panes::Tee(1), deep: 0.50, bar: 0.07, ..WIN };

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.38, lot.d / 2.0 - 0.38, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let up = if lot.shape == 2 { (n as f64 * 0.22).round().clamp(1.0, 6.0) as i32 } else { 0 };
    let main = n - up;
    let ring = block([-hw, -hd, hw, hd], 0.0);
    let low = if lot.ground == 3 && n >= 5 { 2 } else { 1 };
    k.foot(low);
    let solid = lot.shape == 3;
    colonnade(&mut k, &sides(&ring), lot.ground, low, solid, slim);
    let z = k.z(low);
    tier(&mut k, &ring, z, low..main, solid, up == 0);
    k.area(&ring, low);
    if up > 0 {
        let d = (slim * 0.11).clamp(1.3, 3.0);
        let r = block([-hw + d, -hd + d, hw - d, hd - d], 0.0);
        let z = k.z(main);
        tier(&mut k, &r, z, main..n, false, true);
    }
    k.info.pave = PAVE;
    k.info
}
/// how much of a wall is solid at each end, and how far that stands out
fn end(l: f64, solid: bool) -> (f64, f64) { if solid { ((l * 0.13).clamp(1.5, 4.2), FIN + 0.02) } else { ((l * 0.045).clamp(0.62, 1.5), FIN) } }
/// The cells of a wall `l` long between its ends.
fn cells(l: f64, solid: bool) -> Vec<V2> {
    let c = end(l, solid).0;
    let room = l - 2.0 * c + PIER;
    let n = match round_even(room / 2.25).max(2.0) as usize { 5 => 6, n => n };
    let one = room / n as f64;
    (0..n).map(|i| { let a = c + i as f64 * one; [a, a + one - PIER] }).collect()
}
/// On how many cells each bay of the colonnade stands: threes, and twos where they make it even.
fn feet(n: usize) -> Vec<usize> {
    let mut v = vec![3; n / 3 + 1];
    match n % 3 {
        _ if n < 4 => return vec![n],
        0 => { v.pop(); }
        1 => { v[0] = 2; v[n / 3] = 2 }
        _ if (n / 3) % 2 == 0 => v[n / 6] = 2,
        _ => { v.push(3); let q = v.len(); for i in [0, 1, q - 2, q - 1] { v[i] = 2 } }
    }
    v
}
/// A pier between two cells: its sides slant, so that one of them is always lighter than the wall and one darker.
fn pier(k: &mut Kit, s: &Side, u: V2, z: V2) {
    if k.m.l == 2 { k.quad(s, "Wall", [u[0] + 0.06, u[1] - 0.06], z, FIN); return }
    let t = 0.11;
    k.quad(s, "Wall", [u[0] + t, u[1] - t], z, FIN);
    for (a, b) in [([u[0], 0.0], [u[0] + t, FIN]), ([u[1] - t, FIN], [u[1], 0.0])] { k.m.quad("Wall", s.at(a[0], a[1], z[0]), s.at(b[0], b[1], z[0]), s.at(b[0], b[1], z[1]), s.at(a[0], a[1], z[1])) }
}
/// The two ends of a wall from the ground or a terrace up. (Each fills the corner on its left.)
fn ends(k: &mut Kit, s: &Side, z: V2, solid: bool) {
    let (c, o) = end(s.l, solid);
    k.bx(s, "Wall", [-o, c], [0.0, o], z, "kbt");
    k.bx(s, "Wall", [s.l - c, s.l], [0.0, o], z, "kbtr");
    // the joints between two pours
    if solid && k.m.near() { for f in 1..k.n { let y = k.z(f); if y > z[0] + 0.5 && y < z[1] { for u in [[-o, c], [s.l - c, s.l + o]] { k.quad(s, "Joint", u, [y, y + 0.09], o + 0.006) } } } }
}
/// The wall behind the piers with a window in every cell.
fn field(k: &mut Kit, s: &Side, z: V2, c: &[V2], rows: &[V2]) {
    k.grid(s, &Grid { u: s.span(0.0), z, cols: c, rows, win: &CELL, ..GRID });
    // (from afar the kit draws no sides of holes: next to a corner of the building one would look past the glass)
    if k.m.near() { return }
    for (u, a, b) in [(c[0][0], 0.0, -0.4), (c[c.len() - 1][1], -0.4, 0.0)] { k.m.quad("Wall", s.at(u, a, z[0]), s.at(u, b, z[0]), s.at(u, b, z[1]), s.at(u, a, z[1])) }
}
/// One tier from `z` up: a cell for every window, and over the last row an attic or, under another tier, a plain parapet.
fn tier(k: &mut Kit, ring: &[V2], z: f64, f: Range<i32>, solid: bool, last: bool) {
    let ss = sides(ring);
    let roof = k.z(f.end);
    let (under, high) = (roof - 0.12, if last { 1.85 } else { 0.95 });
    let band = roof + if last { 1.18 } else { -0.12 };
    for s in &ss {
        let c = cells(s.l, solid);
        let rows = k.rows(f.start, f.end, LOW, HIGH);
        field(k, s, [z, under], &c, &rows);
        for p in c.windows(2) { pier(k, s, [p[0][1], p[1][0]], [z, band]) }
        ends(k, s, [z, if solid { roof + high } else { band }], solid);
        // the upper corners of the cells are rounded
        if k.m.near() { for c in &c { for r in &rows { for (u, t) in [(c[0], 0.24), (c[1], -0.24)] {
            let q = [s.at(u, 0.04 - CELL.deep, r[1]), s.at(u, 0.04 - CELL.deep, r[1] - 0.24), s.at(u + t, 0.04 - CELL.deep, r[1])];
            if t > 0.0 { k.m.poly("Wall", &q) } else { k.m.poly("Wall", &[q[0], q[2], q[1]]) }
        } } } }
        // the attic: a ledge, dark louvres behind the piers, and the plain band flush with these
        if last {
            let u = [c[0][0], c[c.len() - 1][1]];
            k.quad(s, "Wall", u, [under, roof + 0.30], 0.15);
            k.strip(s, "Wall", Some(u), 0.0, 0.15, roof + 0.30, true);
            k.quad(s, "Vent", u, [roof + 0.30, band], 0.02);
            if k.m.near() { for i in 1..4 { let y = roof + 0.30 + 0.22 * i as f64; k.quad(s, "Frame", u, [y - 0.03, y + 0.03], 0.04) } }
        }
        k.quad(s, "Wall", s.span(FIN), [band, roof + high], FIN);
        k.strip(s, "Wall", None, 0.0, FIN, band, false);
    }
    k.steps(&ss, "Cap", roof + high, 0.0, &[[0.20, FIN + 0.34]]);
    k.roof(ring, roof, high + 0.10, "Wall", "Cap", "Roof", !last);
    k.area(ring, f.end - f.start);
}
/// The street level: columns under every second or third pier, and behind them a glazed lobby, shops, or shops with a glazed
/// floor over them. At the back the cells come down to the ground.
fn colonnade(k: &mut Kit, ss: &[Side], ground: u8, floors: i32, solid: bool, slim: f64) {
    let top = k.z(floors);
    let beam = top - 0.90;
    let back = (if ground == 2 { 1.0f64 } else { 2.5 }).min(slim * 0.14);
    for s in ss {
        let cell = cells(s.l, solid);
        // the deep beam that carries the grid
        k.quad(s, "Wall", s.span(FIN), [beam, top + 0.20], FIN);
        k.strip(s, "Wall", None, -0.05, FIN, top + 0.20, true);
        ends(k, s, [0.0, top + 0.20], solid);
        if !s.street() {
            let rows: Vec<V2> = (0..floors).map(|f| [k.z(f) + if f == 0 { 1.2 } else { LOW }, if f == floors - 1 { beam - 0.15 } else { k.z(f + 1) - 0.6 }]).collect();
            field(k, s, [0.0, beam], &cell, &rows);
            k.strip(s, "Wall", None, 0.0, FIN, beam, false);
            continue;
        }
        // the walk behind the columns: it turns the corner of the streets, and ends at the walls of the two backs
        let c = end(s.l, solid).0;
        let a = if s.main() { Side { e: [0.0, 1.0], ..s.part(c, s.l) } } else { Side { e: [1.0, 0.0], ..s.part(0.0, s.l - c) } };
        k.strip(&a, "Ceiling", None, -back, FIN, beam, false);
        k.strip(&a, "Pave", None, -back, FIN, PAVE, true);
        k.bx(s, "Wall", if s.main() { [0.0, c] } else { [s.l - c, s.l] }, [-back, 0.0], [0.0, beam], if s.main() { "fkblt" } else { "fkbrt" });
        // the columns, narrower at the foot
        let mut x = vec![c];
        let mut at = 0;
        for n in feet(cell.len()) { at += n; x.push(if at < cell.len() { (cell[at - 1][1] + cell[at][0]) / 2.0 } else { s.l - c }) }
        for u in &x[1..x.len() - 1] { column(k, s, *u, beam) }
        if s.main() && !solid { corner(k, s, beam) }
        if s.main() { for u in &mut x { *u -= c } }
        inside(k, &a, &x, ground, floors, beam, back);
    }
}
fn column(k: &mut Kit, s: &Side, u: f64, z: f64) {
    let r = |b: f64, d: f64| [s.p(u - b, FIN), s.p(u + b, FIN), s.p(u + b, FIN - d), s.p(u - b, FIN - d)];
    k.m.loft("Wall", &r(0.36, 0.80), &r(0.62, 1.0), 0.0, z);
}
/// the column that stands on the corner of the two streets
fn corner(k: &mut Kit, s: &Side, z: f64) {
    let r = |b: f64| [s.p(s.l + FIN - b, FIN), s.p(s.l + FIN, FIN), s.p(s.l + FIN, FIN - b), s.p(s.l + FIN - b, FIN - b)];
    k.m.loft("Wall", &r(0.90), &r(1.20), 0.0, z);
}
/// The wall behind the columns, `back` from the front; `x`: where the columns stand.
fn inside(k: &mut Kit, a: &Side, x: &[f64], ground: u8, floors: i32, beam: f64, back: f64) {
    let (s, from) = (a.out(-back), a.u0(-back));
    let head = if floors > 1 { GH - 0.7 } else { beam - 0.35 };
    let shop = Shop { frame: "Frame", foot: "Foot", board: if ground == 1 { "" } else { "Board" }, ..SHOP };
    let door = Entry { wide: 3.0, frame: "Frame", ..ENTRY };
    let bays: Vec<V2> = x.windows(2).map(|x| [(x[0] - from + 0.30).max(0.30), (x[1] - from - 0.30).min(s.l - 0.30)]).collect();
    let mid = if s.main() { bays.len() / 2 } else { usize::MAX };
    let mut holes: Vec<(Hole, u8)> = vec![];
    for (i, b) in bays.iter().enumerate() {
        if b[1] - b[0] < 1.3 { continue }
        if i != mid { holes.push((hole(*b, 0.0, head), 1)); continue }
        // the entrance of the house, with glass beside it
        let (c, e) = ((b[0] + b[1]) / 2.0, door.wide.min(b[1] - b[0]) / 2.0);
        for (u, kind) in [([b[0], c - e - 0.15], 0), ([c - e, c + e], 2), ([c + e + 0.15, b[1]], 0)] { if u[1] - u[0] > 0.7 { holes.push((hole(u, 0.0, head), kind)) } }
    }
    let only: Vec<Hole> = holes.iter().map(|h| h.0).collect();
    k.panel(&s, "Hall", [0.0, s.l], [0.0, if floors > 1 { GH } else { beam }], 0.0, &only);
    // (the door of the house comes first in the list of doors)
    let mut order: Vec<usize> = (0..holes.len()).collect();
    order.sort_by_key(|i| holes[*i].1 != 2);
    for i in order {
        let (h, kind) = &holes[i];
        // (one looks along this wall from the corner: past the edge of the glass it is dark, not the sky)
        if *kind != 2 && k.m.near() { k.quad(&s, "Iron", [(h.u[0] - 0.3).max(0.02), (h.u[1] + 0.3).min(s.l - 0.02)], [0.0, head + 0.3], -0.42) }
        match kind {
            2 => k.entrance(&s, h, 0.0, "Hall", &door),
            1 if ground > 1 => k.shop(&s, h, 0.0, "Hall", &shop, Some(if i % 2 == 0 { 0.8 } else { 0.2 })),
            _ => k.shop(&s, h, 0.0, "Hall", &Shop { board: "", ..shop }, None),
        }
    }
    if floors > 1 {
        let up: Vec<V2> = bays.into_iter().filter(|b| b[1] - b[0] > 1.3).collect();
        k.grid(&s, &Grid { mat: "Hall", u: [0.0, s.l], z: [GH, beam], cols: &up, rows: &[[GH + 0.35, beam - 0.25]], win: &Win { panes: Panes::Leaves(4), deep: 0.2, ..WIN }, ..GRID });
    }
    // lamps in the ceiling, and low hedges between the columns of a house without shops
    for (i, x) in x.windows(2).enumerate() {
        let c = (x[0] + x[1]) / 2.0;
        if k.m.near() { k.strip(a, "Glow", Some([c - 0.22, c + 0.22]), -back * 0.62, -back * 0.62 + 0.44, beam - 0.012, false) }
        if ground == 1 && i != mid && x[1] - x[0] > 3.6 { k.bx(a, "Wall", [x[0] + 0.95, x[1] - 0.95], [FIN - 0.80, FIN - 0.12], [PAVE, 0.50], "b"); k.bx(a, "Hedge", [x[0] + 1.03, x[1] - 1.03], [FIN - 0.72, FIN - 0.20], [0.50, 0.90], "b") }
    }
}
