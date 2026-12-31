//! TUDOR TOWER, after Prospect Tower, Tudor City, New York, 1927: rough brown brick over a stone base with flat pointed
//! arches, leaded casements with stone sills and heads, shallow bays of the same brick that climb to steep stone gables, a
//! battlement round the roof. Shapes: gables and
//! battlements; two setbacks under a tank house with stone pinnacles; a steep slate roof with dormers and chimneys.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 4.8;
const FL: f64 = 3.2;
const SILL: f64 = 0.82;
const HEAD: f64 = 2.60;
/// a bay with its three lights, and how far it stands out
const BAY: f64 = 3.7;
const OUT: f64 = 0.32;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.35 - OUT, lot.d / 2.0 - 0.35 - OUT, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let set = (slim * 0.10).clamp(1.3, 2.6);
    let tiers = if lot.shape == 2 && slim > 9.0 && n >= 7 { if n >= 11 && slim > 13.0 { 2 } else { 1 } } else { 0 };
    let each = if n >= 22 { 3 } else if n >= 14 { 2 } else { 1 };
    let slate = (lot.shape == 3 && n >= 5) as i32;
    let main = n - tiers * each - slate;
    let base = if main >= 16 { 3 } else if main >= 6 { 2 } else { 1 };
    k.foot(base);
    let r = [-hw, -hd, hw, hd];
    let (ring, kind) = bayed(r, k.m.pick(OUT, OUT, 0.0), marks);
    let ss = sides(&ring);
    let low = block(grow([-hw, -hd, hw, hd], OUT + 0.08), 0.0);
    foot(&mut k, &sides(&low), lot.ground, base);
    let mut z = k.ledge(&sides(&low), "Stone", k.z(base) - 0.22, 0.0, &[[0.14, 0.12], [0.18, 0.24]]);
    k.m.poly("Stone", &low.iter().map(|p| at(*p, z - 0.01)).collect::<Vec<_>>());
    // the brick, a string course every eight floors or so
    let parts = round_even((main - base) as f64 / 8.0).max(1.0) as i32;
    for i in 0..parts {
        let f = base + (main - base) * i / parts..base + (main - base) * (i + 1) / parts;
        for (s, b) in ss.iter().zip(&kind) { wall(&mut k, s, *b, z, f.clone()) }
        if i + 1 < parts { z = k.ledge(&ss, "Stone", k.z(f.end) - 0.10, 0.0, &[[0.16, 0.08], [0.14, 0.18]]) }
    }
    let roof = k.z(main);
    // the bays end in gables of stone, the brick between them in teeth
    let y = k.ledge(&ss, "Stone", roof - 0.16, 0.0, &[[0.14, 0.10], [0.20, 0.24]]);
    let teeth = y + 0.85;
    k.roof(&ring, roof, teeth - roof - 0.12, "Wall", "Stone", "Roof", true);
    k.area(&ring, main);
    let high = if tiers > 0 || slate > 0 { 2.6 } else { 3.4 };
    for (s, b) in ss.iter().zip(&kind) {
        if *b == Bit::Turn { continue }
        if *b == Bit::Bay { gable(&mut k, s, y, high); continue }
        k.battlement(s, "Wall", "Stone", teeth, 0.72, 0.95, 0.36);
    }
    let full = [-hw, -hd, hw, hd];
    if slate > 0 {
        let q = grow(r, -0.45);
        let (z, h) = (teeth - 0.25, FL + 0.6);
        let run = (slim * 0.20).clamp(1.4, 3.4);
        let deck = k.hip(q, z, 0.0, run, h, "Slate", "", 1.0);
        for (s, m) in sides(&block(q, 0.0)).iter().zip(sides(&block(r, 0.0)).iter().map(marks)) {
            let n = round_even((s.l - 2.4) / 3.6).max(1.0) as usize;
            let b = (s.l - 2.0) / n as f64;
            for i in 0..n { let c = 1.0 + (i as f64 + 0.5) * b; if !m.iter().any(|m| c > m[0] - 1.3 && c < m[1] + 0.5) { k.dormer(s, c, z, h / run, 0.35, 0.78, 1.45, "Wall", "Slate") } }
        }
        let t = block(deck, 0.0);
        k.ledge(&sides(&t), "Stone", z + h, 0.0, &[[0.16, 0.10], [0.14, 0.20]]);
        k.roof(&t, z + h, 0.32, "Stone", "Stone", "Roof", false);
        k.area(&t, 1);
        for s in sides(&block(r, 0.0)).iter().filter(|s| !s.street()) { let n = (s.l / 13.0).round().max(1.0) as usize; for j in 0..n { k.chimney("Wall", "Stone", s.p(s.l * (j as f64 + 0.5) / n as f64, -1.1), if s.o[1].abs() > 0.5 { [1.15, 0.5] } else { [0.5, 1.15] }, [roof, z + h + 2.4]) } }
        if k.info.trays.is_empty() { k.info.eaves = z + h }
        return k.info;
    }
    for i in 1..=tiers {
        let q = grow(full, -set * i as f64);
        let (f0, last) = (main + (i - 1) * each, i == tiers);
        let (f1, z0) = (f0 + each, k.z(f0));
        let ring = block(q, 0.0);
        let ss = sides(&ring);
        for s in &ss { plain(&mut k, s, z0, f0..f1, last && s.street()) }
        let y = k.ledge(&ss, "Stone", k.z(f1) - 0.16, 0.0, &[[0.14, 0.10], [0.20, 0.24]]);
        k.roof(&ring, k.z(f1), y + 0.73 - k.z(f1), "Wall", "Stone", "Roof", !last);
        for s in &ss { k.battlement(s, "Wall", "Stone", y + 0.85, 0.66, 0.9, 0.36) }
        k.area(&ring, each);
        if last { pinnacles(&mut k, q, y) }
    }
    if tiers == 0 {
        let d = if ss.iter().zip(&kind).any(|b| *b.1 == Bit::Bay) { 0.5 } else { 0.5 };
        let t = crate::Tray { x0: r[0] + d, y0: r[1] + d, x1: r[2] - d, y1: r[3] - d, z: roof + 0.02 };
        if t.x1 - t.x0 > 2.0 && t.y1 - t.y0 > 2.0 { k.info.trays.push(t) }
    }
    k.info
}
/// Where the bays of a front are: none at a corner, about twelve metres apart, one in the middle of a short front.
fn marks(s: &Side) -> Vec<V2> {
    if !s.street() || s.l < 9.0 { return vec![] }
    let n = ((s.l - 2.0) / 11.5).round().max(1.0) as usize;
    let one = s.l / n as f64;
    (0..n).map(|i| { let c = one * (i as f64 + 0.5); [c - BAY / 2.0, c + BAY / 2.0] }).collect()
}
const LEAD: Win = Win { panes: Panes::Steel(3, 4), frame: "Frame", deep: 0.20, bar: 0.06, sill: "Stone", ..WIN };
/// The windows of a brick wall: a narrow one and a broad one in turn.
fn casements(l: f64, street: bool) -> Vec<V2> {
    let one = spread(l, 0.55, if street { 2.9 } else { 3.3 }, 1.10);
    let n = one.len();
    one.into_iter().enumerate().map(|(i, u)| { let c = (u[0] + u[1]) / 2.0; let i = i.min(n - 1 - i); if street && i % 2 == 1 { [c - 1.0, c + 1.0] } else { [c - 0.52, c + 0.52] } }).collect()
}
fn plain(k: &mut Kit, s: &Side, z0: f64, f: Range<i32>, rich: bool) {
    let win = Win { over: if rich { Over::Hood("Stone") } else { Over::None }, sill: "", ..LEAD };
    let cols = casements(s.l, s.street());
    let rows = k.rows(f.start, f.end, SILL, HEAD);
    k.windows(s, &Grid { u: s.span(0.0), z: [z0, k.z(f.end)], cols: &cols, rows: &rows, win: &win, ..GRID });
    if !rich { k.heads(s, "Stone", &cols, &rows, 0.14, 0.20) }
    k.sills(s, "Stone", &cols, &rows);
}
fn wall(k: &mut Kit, s: &Side, b: Bit, z0: f64, f: Range<i32>) {
    let (u, z) = (s.span(0.0), [z0, k.z(f.end)]);
    match b {
        Bit::Turn => k.quad(s, "Wall", u, z, 0.0),
        Bit::Plain => plain(k, s, z0, f, false),
        Bit::Bay => {
            // the wall's brick round three lights with a bar across, on one sill and under one head of stone
            let cols = split(&[[0.42, s.l - 0.42]], 3, 0.20);
            let win = Win { panes: Panes::Steel(2, 5), sill: "", deep: 0.24, ..LEAD };
            let rows = k.rows(f.start, f.end, SILL, HEAD);
            k.windows(s, &Grid { u, z, cols: &cols, rows: &rows, win: &win, ..GRID });
            let all = [[cols[0][0], cols[cols.len() - 1][1]]];
            k.heads(s, "Stone", &all, &rows, 0.14, 0.20);
            k.sills(s, "Stone", &all, &rows);
            // ribs of brick up its edges, and between the floors a raised panel under each light
            if k.m.near() {
                for u in [[0.0, 0.20], [s.l - 0.20, s.l]] { k.bx(s, "Wall", u, [0.0, 0.09], z, "kbt") }
                if k.lean < 2 { for r in rows.iter().skip(1) { for c in &cols { k.bx(s, "Wall", [c[0] + 0.08, c[1] - 0.08], [0.0, 0.07], [r[0] - 1.02, r[0] - 0.36], "kb") } } }
            }
        }
    }
}
/// The steep gable of stone over a bay, with a window in it and a finial.
fn gable(k: &mut Kit, s: &Side, z: f64, high: f64) {
    let l = s.l;
    let e = 0.5;
    k.gable(s, "Stone", "Stone", z - 0.02, &[[0.0, z + 0.95], [e, z + 0.95], [l / 2.0, z + 0.95 + high], [l - e, z + 0.95], [l, z + 0.95]], [-0.42, 0.03]);
    let w = 0.55;
    let win = Win { panes: Panes::Leaves(2), over: Over::None, sill: "", ..LEAD };
    k.framed(s, &Hole { u: [l / 2.0 - w, l / 2.0 + w], z: [z + 0.42, z + 1.95], arch: w * 0.8 }, 0.18, 0.18, "Panel", &win);
    if !k.m.mid() { return }
    let tip = z + 0.95 + high;
    let p = s.p(l / 2.0, -0.2);
    k.m.loft("Stone", &ngon(p[0], p[1], 0.17, 4, 0.5), &ngon(p[0], p[1], 0.03, 4, 0.5), tip + 0.1, tip + 1.25);
    // the little posts at its feet
    for u in [0.22, l - 0.22] { let p = s.p(u, -0.12); k.m.bx("Stone", p[0] - 0.24, p[1] - 0.24, z + 0.9, p[0] + 0.24, p[1] + 0.24, z + 1.45, "b"); k.m.loft("Stone", &ngon(p[0], p[1], 0.30, 4, 0.5), &ngon(p[0], p[1], 0.03, 4, 0.5), z + 1.45, z + 2.2) }
}
/// Stone pinnacles at the corners of the last tier.
fn pinnacles(k: &mut Kit, q: [f64; 4], z: f64) {
    let e = 0.42;
    for (x, y) in [(q[0] + e, q[1] + e), (q[2] - e, q[1] + e), (q[2] - e, q[3] - e), (q[0] + e, q[3] - e)] {
        k.m.bx("Stone", x - e - 0.06, y - e - 0.06, z, x + e + 0.06, y + e + 0.06, z + 2.1, "b");
        k.m.loft("Stone", &ngon(x, y, e * 1.35, 4, 0.5), &ngon(x, y, 0.05, 4, 0.5), z + 2.1, z + 4.3);
    }
}
/// The stone base: tall windows with flat pointed heads and an arched doorway; shops; or garden walls with hedges.
fn foot(k: &mut Kit, ss: &[Side], ground: u8, base: i32) {
    let top = k.z(base) - 0.22;
    let win = Win { panes: Panes::Steel(3, 4), frame: "Frame", deep: 0.30, sill: "Stone", over: Over::Ring("Stone", 0.26), ..WIN };
    let door = Entry { wide: 2.8, head: 0.85, frame: "Door", stone: "Stone", cover: if ground == 2 { Cover::None } else { Cover::Cloth("Canopy") }, lamps: true, ..ENTRY };
    let shop = Shop { frame: "Door", awning: "Awning", ..SHOP };
    let g = Street { bay: if ground == 2 { 4.7 } else { 0.0 }, pier: 0.9, end: 0.8, head: 0.95, arch: 0.22, shop: &shop, entry: if ground == 2 { Entry { stone: "", ..door } } else { door }, win: &win, win_wide: 1.75, back: 3.6, sill: 0.95, ..STREET };
    k.street(ss, &g, GH, 0.0);
    if ground == 3 { for s in ss.iter().filter(|s| s.street()) {
        // (the hedges leave the way to the door free)
        let runs = if s.main() { vec![[0.0, s.l / 2.0 - 2.5], [s.l / 2.0 + 2.5, s.l]] } else { vec![[0.5, s.l]] };
        for u in runs { if u[1] - u[0] > 1.0 { k.bx(s, "Wall", u, [0.30, 0.62], [0.0, 0.62], "k"); k.bx(s, "Stone", [u[0] - 0.04, u[1] + 0.04], [0.27, 0.66], [0.62, 0.72], ""); k.bx(s, "Hedge", u, [0.0, 0.30], [0.0, 0.95], "bk") } }
    } }
    if base < 2 { return }
    let z = k.ledge(ss, "Stone", GH - 0.10, 0.0, &[[0.12, 0.08], [0.12, 0.16]]);
    for s in ss {
        let cols = casements(s.l, s.street());
        k.windows(s, &Grid { mat: "Base", u: s.span(0.0), z: [z, top], cols: &cols, rows: &k.rows(1, base, SILL, HEAD), win: &Win { over: Over::None, sill: "", trim: "Stone", trim_w: 0.16, ..LEAD }, ..GRID });
    }
}
