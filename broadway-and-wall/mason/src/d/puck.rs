//! ROUND ARCH WORKS, after the Puck Building, Lafayette Street, New York, 1886: red brick in great round arches that grow
//! narrower toward the top, one to a bay at the street, two over it, four under a corbelled cornice. Shapes: the even block;
//! a corner tower with a copper roof; a last floor or two set back, in the same arches.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.0;
const FL: f64 = 3.9;
/// about so wide is a bay, the brick pier between two, and so far that pier stands out
const PITCH: f64 = 4.7;
const PIER: f64 = 1.02;
const OUT: f64 = 0.26;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.6, lot.d / 2.0 - 0.6, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let up = if lot.shape == 3 && n >= 4 && slim > 9.0 { if n >= 9 { 2 } else { 1 } } else { 0 };
    let main = n - up;
    let base = if main >= 5 { 2 } else { 1 };
    k.foot(base);
    let r = [-hw, -hd, hw, hd];
    let ring = block(r, 0.0);
    let ss = sides(&ring);
    // the street arches, then groups of two or three floors under one row of arches each, then the small arches of the last floor
    let last = if main - base >= 2 { 1 } else { 0 };
    let mid = main - base - last;
    let parts = (mid as f64 / 3.0).ceil() as i32;
    let mut cuts: Vec<Range<i32>> = (0..parts).map(|i| base + mid * i / parts..base + mid * (i + 1) / parts).collect();
    if last > 0 { cuts.push(main - 1..main) }
    for s in &ss { foot(&mut k, s, lot.ground, base) }
    let y = k.z(base);
    let mut z = belt(&mut k, &ss, y, true);
    for (i, f) in cuts.iter().enumerate() {
        let top = last > 0 && i + 1 == cuts.len();
        for s in &ss { rank(&mut k, s, z, f.clone(), if top { 4 } else { 2 }) }
        if i + 1 < cuts.len() { let y = k.z(f.end); z = belt(&mut k, &ss, y, false) }
    }
    let roof = k.z(main);
    // the brick piers, from the stone belt to the cornice
    let from = k.z(base) + 0.36;
    for s in &ss { for u in piers(s) { k.pier(s, "Wall", u, [0.0, OUT], [from, roof - 0.30], false); if k.m.near() { for f in &cuts { let y = k.z(f.end) - 0.12; k.bx(s, "Stone", [u[0] - 0.05, u[1] + 0.05], [OUT, OUT + 0.06], [y - 0.36, y - 0.14], "k") } } } }
    let top = crown(&mut k, &ss, roof);
    k.roof(&ring, roof, top - roof + 0.55, "Wall", "Stone", "Roof", up > 0);
    // the piers go on through the parapet
    if k.m.mid() { for s in ss.iter().filter(|s| s.street()) { for u in piers(s) { let u = [u[0].max(0.0), u[1].min(s.l)]; if u[1] - u[0] > 0.2 { k.bx(s, "Wall", u, [-0.38, 0.14], [top, top + 0.95], "b"); k.bx(s, "Stone", [u[0] - 0.08, u[1] + 0.08], [-0.46, 0.22], [top + 0.95, top + 1.12], "") } } } }
    k.area(&ring, main);
    if lot.shape == 2 { tower(&mut k, r, roof, top, slim) }
    if up > 0 {
        let i = (slim * 0.12).clamp(1.5, 2.8);
        let ring = block(grow(r, -i), 0.0);
        let ss = sides(&ring);
        let (z0, z1) = (roof, k.z(n));
        for s in &ss {
            let cols = split(&spread(s.l, 0.55, PITCH, (PITCH - PIER - 0.2).min(s.l - 1.3)), if s.street() { 3 } else { 1 }, 0.36);
            let win = Win { panes: Panes::Sash(1, 1), frame: "Frame", sill: "Stone", over: Over::Ring("Trim", 0.22), ..WIN };
            if s.street() { k.arches(s, &Grid { mat: "Wall", u: s.span(0.0), z: [z0, z1], cols: &cols, rows: &k.rows(main, n, 0.95, 3.1), win: &win, ..GRID }, 0.5) }
            else { let c: Vec<V2> = cols.iter().map(|c| { let m = (c[0] + c[1]) / 2.0; [m - 0.72, m + 0.72] }).collect(); k.windows(s, &Grid { mat: "Wall", u: s.span(0.0), z: [z0, z1], cols: &c, rows: &k.rows(main, n, 0.95, 3.1), win: &Win { over: Over::None, ..win }, ..GRID }) }
        }
        let y = k.ledge(&ss, "Stone", z1 - 0.10, 0.0, &[[0.16, 0.14], [0.18, 0.34], [0.12, 0.42]]);
        k.roof(&ring, z1, y - z1 + 0.55, "Wall", "Stone", "Roof", false);
        k.area(&ring, up);
    }
    k.info
}
/// The bays of a front: how many, how wide, where the first begins.
fn bays(s: &Side) -> (usize, f64, f64) {
    let end = PIER * 0.55;
    let n = round_even((s.l - 2.0 * end + PIER * 0.0) / PITCH).max(1.0) as usize;
    (n, (s.l - 2.0 * end) / n as f64, end)
}
/// where the piers between the bays stand, and those at the ends
fn piers(s: &Side) -> Vec<V2> {
    let (n, b, e) = bays(s);
    (0..=n).map(|i| { let u = e + b * i as f64; if i == 0 { [s.u0(OUT), e + PIER / 2.0] } else if i == n { [s.l - e - PIER / 2.0, s.u1(OUT)] } else { [u - PIER / 2.0, u + PIER / 2.0] } }).collect()
}
/// the wide openings of a front, one to a bay
fn wide(s: &Side, more: f64) -> Vec<V2> { let (n, b, e) = bays(s); (0..n).map(|i| { let u = e + b * i as f64; [u + PIER / 2.0 + more, u + b - PIER / 2.0 - more] }).collect() }
/// Some floors under one row of arches, `n` to a bay.
fn rank(k: &mut Kit, s: &Side, z0: f64, f: Range<i32>, n: usize) {
    let street = s.street();
    let gap = if n == 2 { 0.46 } else { 0.30 };
    let w = wide(s, if n == 2 { 0.12 } else { 0.10 });
    let n = if w[0][1] - w[0][0] < 2.3 { n / 2 } else if n == 4 && w[0][1] - w[0][0] < 3.4 { 3 } else { n };
    let mut cols = split(&w, n.max(1), gap);
    if !street { cols = w.iter().map(|c| { let m = (c[0] + c[1]) / 2.0; [m - 0.72, m + 0.72] }).collect() }
    let (r, end) = ((cols[0][1] - cols[0][0]) / 2.0, k.z(f.end));
    let head = end - if n > 2 { 0.98 } else { 0.72 };
    let holes: Vec<Hole> = cols.iter().map(|u| Hole { u: *u, z: [k.z(f.start) + 0.72, head], arch: if street { r } else { 0.25 } }).collect();
    let rows = k.rows(f.start, f.end, 0.50, 2.98);
    let win = Win { panes: Panes::Sash(1, 1), frame: "Frame", bar: 0.075, sill: "Stone", over: if street { Over::Ring("Trim", if n > 2 { 0.22 } else { 0.30 }) } else { Over::None }, ..WIN };
    k.tall(s, &Tall { mat: "Wall", back: "Panel", u: s.span(0.0), z: [z0, end], w: 0.0, deep: 0.34, low: 0.0, win: &win }, &holes, &rows);
    // the arches spring from a line of stone
    if k.m.mid() && street { let y = head - r; let mut x = s.u0(0.0); for h in holes.iter().map(|h| h.u).chain([[s.u1(0.0), 0.0]]) { if h[0] - x > 0.05 { k.quad(s, "Trim", [x, h[0]], [y - 0.10, y + 0.10], 0.035) } x = h[1] } }
}
/// A line of stone round the block. The great one lies on the street level.
fn belt(k: &mut Kit, ss: &[Side], z: f64, great: bool) -> f64 {
    if great { k.ledge(ss, "Stone", z - 0.12, 0.0, &[[0.16, 0.34], [0.20, 0.44], [0.12, 0.52]]) } else { k.ledge(ss, "Stone", z - 0.12, 0.0, &[[0.14, 0.32], [0.14, 0.40]]) }
}
/// The cornice: a frieze of brick on small arches, a stone crown.
fn crown(k: &mut Kit, ss: &[Side], z: f64) -> f64 {
    let y = z - 0.30;
    if k.m.mid() { for s in ss.iter().filter(|s| s.street()) {
        let n = ((s.l + 0.7) / k.m.pick(0.62, 1.24, 1.0)).round() as usize;
        let at: Vec<f64> = (0..n).map(|i| -0.35 + (i as f64 + 0.5) * (s.l + 0.7) / n as f64).collect();
        k.row(s, "Trim", &at, 0.0, y - 0.42, [0.24, 0.42, 0.46]);
    } }
    k.ledge(ss, "Wall", y, 0.0, &[[0.30, 0.50], [0.34, 0.58]]);
    k.ledge(ss, "Stone", y + 0.64, 0.0, &[[0.16, 0.72], [0.18, 0.92], [0.12, 1.0]])
}
/// The street level, with the floor over it where the building is tall enough: one great arch to a bay.
fn foot(k: &mut Kit, s: &Side, ground: u8, base: i32) {
    let top = k.z(base) - 0.12;
    if !s.street() {
        let cols: Vec<V2> = wide(s, 0.0).iter().map(|c| { let m = (c[0] + c[1]) / 2.0; [m - 0.85, m + 0.85] }).collect();
        let rows = [vec![[1.2, 3.7]], k.rows(1, base, 0.8, 3.0)].concat();
        let w = 0.16;
        k.windows(s, &Grid { mat: "Base", u: s.span(w), z: [0.0, top], w, cols: &cols, rows: &rows, win: &Win { sill: "Stone", ..WIN }, ..GRID });
        return;
    }
    let w = 0.16;
    let deep = 0.62;
    let cols = wide(s, 0.05);
    let half = (cols[0][1] - cols[0][0]) / 2.0;
    let crown = top - 0.62;
    // (a flatter arch where one floor is all there is)
    let arch = if base > 1 { half } else { half.min(1.0) };
    let mid = if s.main() { cols.len() / 2 } else { usize::MAX };
    let holes: Vec<Hole> = cols.iter().enumerate().map(|(i, u)| Hole { u: *u, z: [if ground == 1 && i != mid { k.m.pick(0.75, 0.75, 0.9) } else { 0.0 }, crown], arch }).collect();
    let y = GH - 0.62;
    let rows = if base > 1 { [vec![[if ground == 1 { 0.85 } else { y - 1.0 }, y - 0.15]], k.rows(1, base, 0.30, 2.98)].concat() } else { vec![[if ground == 1 { 0.85 } else { 0.0 }, crown]] };
    let win = Win { panes: Panes::Leaves(3), frame: "Door", bar: 0.09, sill: "Stone", over: Over::Ring("Trim", 0.42), ..WIN };
    let low = if ground == 1 { 0.0 } else if base > 1 { y } else { 0.0 };
    let from = if ground == 1 { 0.0 } else { low };
    let mut glaze = Tall { mat: "Base", back: "Door", u: s.span(w), z: [0.0, top], w, deep, low: from, win: &win };
    if ground > 1 && base == 1 { glaze.low = 0.0 }
    k.tall(s, &glaze, &holes, &rows);
    if !k.m.mid() && ground > 1 { for h in &holes { k.quad(s, "Shop", h.u, [0.0, y - 0.4], w - 0.3) } }
    let shop = Shop { frame: "Door", foot: "Foot", awning: if ground == 2 { "Awning" } else { "" }, deep, ..SHOP };
    for (i, h) in holes.iter().enumerate() {
        let back = w - deep;
        if i == mid {
            // (under the arch's glass: a screen of metal and glass round the door)
            if ground > 1 {
                let z = if base > 1 { y } else { crown - arch };
                if glaze.low > 0.0 { k.cheeks(s, "Base", h.u, [back, w], [0.0, z]); k.quad(s, "Door", h.u, [0.0, y], back) }
                let side = h.mid() - 1.35f64.min(half - 0.1) - 0.2;
                if side - h.u[0] > 0.35 { for u in [[h.u[0] + 0.10, side], [2.0 * h.mid() - side, h.u[1] - 0.10]] { k.pane(s, "Lobby", u, [0.35, 3.4], back + 0.02, 0.0) } }
            }
            k.doorway(s, h.mid(), 1.35f64.min(half - 0.1), back, 3.7, 0.26, "Door");
            if k.m.near() { k.lamps(s, &[h.u[0] - 0.45, h.u[1] + 0.45], w, 2.3) }
        } else if ground == 2 && base > 1 { k.shop(s, &hole(h.u, 0.0, y), w, "Base", &shop, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
        else if ground > 1 {
            // folding doors of a loading bay (3), or a shop straight in the arch
            if ground == 3 {
                let z = y.min(crown - arch * 0.5) - 0.2;
                if glaze.low > 0.0 { k.cheeks(s, "Base", h.u, [back, w], [0.0, y]); k.quad(s, "Door", h.u, [z - 0.1, y], back) }
                bay_doors(k, s, h, back, z)
            } else { k.door(s, [h.u[0] + 0.3, h.u[0] + 1.35], 0.0, 2.7, back + 0.06, "Door", "Shop", 1); k.bx(s, "Board", [h.u[0], h.u[1]], [back, back + 0.12], [2.9, 3.4], "klr") }
        }
    }
    if ground == 3 { k.marquee(s, [0.4, s.l - 0.4], w, y - 0.55, 1.45, 0.24, "Door") }
    // the piers: a granite foot, and the line the arches spring from
    let mut x = s.u0(w);
    for h in holes.iter().map(|h| h.u).chain([[s.u1(w), 0.0]]) {
        let e = |u: f64, o: f64| if u < 0.0 { s.u0(o) } else if u > s.l { s.u1(o) } else { u };
        if k.m.mid() {
            k.bx(s, "Foot", [e(x, w + 0.08), e(h[0], w + 0.08)], [w, w + 0.08], [0.0, 0.72], "kb");
            if base > 1 { k.bx(s, "Trim", [e(x, w + 0.07), e(h[0], w + 0.07)], [w, w + 0.07], [crown - arch - 0.14, crown - arch + 0.12], "k") }
        }
        x = h[1];
    }
}
/// Timber doors of a loading bay with small windows in them.
fn bay_doors(k: &mut Kit, s: &Side, h: &Hole, w: f64, z: f64) {
    k.bx(s, "Timber", h.u, [w, w + 0.14], [0.0, z], "kblr");
    k.info.doors.push(s.p(h.mid(), 0.0));
    if !k.m.near() { return }
    let n = 4;
    for u in split(&[[h.u[0] + 0.12, h.u[1] - 0.12]], n, 0.10) {
        k.quad(s, "Door", [u[0] - 0.05, u[0]], [0.1, z], w + 0.145);
        k.pane(s, "Shop", [u[0] + 0.14, u[1] - 0.14], [z - 1.15, z - 0.35], w + 0.15, 0.0);
        k.bx(s, "Timber", [u[0] + 0.08, u[1] - 0.08], [w + 0.14, w + 0.18], [0.30, z - 1.45], "k");
    }
}
/// The tower on the street corner: one bay a floor higher than the rest, three arches to a side, under a low copper roof.
fn tower(k: &mut Kit, r: [f64; 4], roof: f64, z: f64, slim: f64) {
    let a = cl(slim * 0.30, 3.4, 5.8);
    let t = [r[2] - a, r[1], r[2], r[1] + a];
    let ring = block(t, 0.0);
    let ss = sides(&ring);
    let top = z + 4.0;
    for s in &ss {
        let cols = split(&[[0.62, s.l - 0.62]], if a > 4.2 { 3 } else { 2 }, 0.34);
        let win = Win { panes: Panes::Leaves(2), frame: "Frame", deep: 0.30, sill: "Stone", over: Over::Ring("Trim", 0.26), ..WIN };
        k.arches(s, &Grid { mat: "Wall", u: s.span(0.0), z: [roof, top], cols: &cols, rows: &[[z + 0.75, top - 0.85]], win: &win, ..GRID }, 0.5);
        for u in [[s.u0(0.18), 0.52], [s.l - 0.52, s.u1(0.18)]] { k.pier(s, "Wall", u, [0.0, 0.18], [z, top - 0.2], false) }
    }
    if k.m.near() { for s in &ss { let n = (s.l / 0.62).round() as usize; let at: Vec<f64> = (0..n).map(|i| (i as f64 + 0.5) * s.l / n as f64).collect(); k.row(s, "Trim", &at, 0.0, top - 0.54, [0.24, 0.40, 0.38]) } }
    let e = k.ledge(&ss, "Stone", top - 0.14, 0.0, &[[0.18, 0.46], [0.20, 0.62], [0.12, 0.70]]);
    let half = a / 2.0;
    k.hip(t, e, 0.45, half, half * 0.95, "Copper", "Copper", 0.75);
    let (x, y) = ((t[0] + t[2]) / 2.0, (t[1] + t[3]) / 2.0);
    let tip = e + half * 0.95;
    k.m.bx("Copper", x - 0.22, y - 0.22, tip - 0.35, x + 0.22, y + 0.22, tip + 0.45, "b");
    if k.m.mid() { k.m.loft("Copper", &ngon(x, y, 0.13, 6, 0.0), &ngon(x, y, 0.03, 6, 0.0), tip + 0.45, tip + 2.1) }
    // the rooftop keeps clear of it
    if let Some(q) = k.info.trays.last_mut() { let (x, y) = (t[0] - 0.5, t[3] + 0.5); if (x - q.x0) * (q.y1 - q.y0) > (q.x1 - q.x0) * (q.y1 - y) { q.x1 = x } else { q.y0 = y } }
    k.info.trays.retain(|t| t.x1 - t.x0 > 2.0 && t.y1 - t.y0 > 2.0);
    if k.info.trays.is_empty() { k.info.eaves = roof }
}
