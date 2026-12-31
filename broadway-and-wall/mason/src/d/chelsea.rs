//! IRON BALCONY HOTEL, after the Hotel Chelsea, West 23rd Street, New York, 1884: red brick with bands of pale stone, long
//! balconies of cast iron across every floor between brick bays that end in gables, and tall chimneys. Shapes: gables; a slate
//! mansard with dormers; a straight cornice.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 4.7;
const FL: f64 = 3.5;
/// a brick bay, how far it stands out, and the balconies in front of the wall between two of them
const BAY: f64 = 4.5;
const OUT: f64 = 0.42;
const DECK: f64 = 1.02;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (hw, hd, n) = (lot.w / 2.0 - 0.38 - OUT, lot.d / 2.0 - 0.38 - OUT, lot.floors as i32);
    let up = (lot.shape == 2 && n >= 4) as i32;
    let main = n - up;
    let far = k.m.pick(0.0, 0.0, OUT * 0.5);
    let r = grow([-hw, -hd, hw, hd], far);
    let (ring, kind) = bayed(r, k.m.pick(OUT, OUT, 0.0), marks);
    let ss = sides(&ring);
    let low = block(grow([-hw, -hd, hw, hd], OUT + 0.06), 0.0);
    street(&mut k, &sides(&low), lot.ground);
    let z0 = k.ledge(&sides(&low), "Stone", GH - 0.24, 0.0, &[[0.16, 0.12], [0.16, 0.26]]);
    k.m.poly("Stone", &low.iter().map(|p| at(*p, z0 - 0.01)).collect::<Vec<_>>());
    let roof = k.z(main);
    // the last floor under a stone course of its own
    let shaft = if main >= 4 { main - 1 } else { main };
    for (s, b) in ss.iter().zip(&kind) { wall(&mut k, s, *b, z0, 1..shaft, false) }
    if shaft < main {
        let z = k.ledge(&ss, "Stone", k.z(shaft) - 0.10, 0.0, &[[0.18, 0.14], [0.14, 0.26]]);
        for (s, b) in ss.iter().zip(&kind) { wall(&mut k, s, *b, z, shaft..main, true) }
    }
    let top = cornice(&mut k, &ss, roof);
    k.roof(&ring, roof, top - roof + 0.55, "Wall", "Stone", "Roof", true);
    k.area(&ring, main);
    // gables over the bays, and chimneys beside them
    let small = lot.shape != 1;
    for (s, b) in ss.iter().zip(&kind) {
        if *b != Bit::Bay || lot.shape == 3 { continue }
        let (l, y) = (s.l, top + 0.4);
        let h = if small { 1.4 } else { 2.9 };
        let path = [[0.0, y + 0.55], [0.42, y + 0.55], [0.42, y + 1.05], [l / 2.0 - 0.42, y + 1.05 + h * 0.9], [l / 2.0 - 0.42, y + 1.05 + h], [l / 2.0 + 0.42, y + 1.05 + h], [l / 2.0 + 0.42, y + 1.05 + h * 0.9], [l - 0.42, y + 1.05], [l - 0.42, y + 0.55], [l, y + 0.55]];
        k.gable(s, "Wall", "Stone", roof + 0.02, &path, [-0.36, 0.02]);
        let win = Win { panes: Panes::Leaves(2), frame: "Frame", ..WIN };
        let (c, w) = (l / 2.0, if small { 0.5 } else { 0.72 });
        if h > 1.5 { k.framed(s, &Hole { u: [c - w, c + w], z: [y + 0.55, y + 2.35], arch: w }, 0.20, 0.24, "Stone", &win) }
    }
    if up > 0 {
        let (z, high) = (top + 0.35, FL - 0.55);
        let q = grow(r, -0.40);
        let run = (lot.w.min(lot.d) * 0.13).clamp(1.0, 1.9);
        let deck = k.hip(q, z, 0.0, run, high, "Slate", "", 1.0);
        for (s, m) in sides(&block(q, 0.0)).iter().zip(sides(&block(r, 0.0)).iter().map(marks)) {
            let n = round_even((s.l - 2.0) / 3.1).max(1.0) as usize;
            let b = (s.l - 1.0) / n as f64;
            for i in 0..n { let c = 0.5 + (i as f64 + 0.5) * b; if !m.iter().any(|m| c > m[0] - 0.9 && c < m[1] - 0.4 + 0.9) { k.dormer(s, c, z, high / run, 0.12, 0.72, 1.55, "Stone", "Metal") } }
        }
        let t = block(deck, 0.0);
        k.ledge(&sides(&t), "Metal", z + high, 0.0, &[[0.14, 0.10], [0.16, 0.20]]);
        k.roof(&t, z + high, 0.36, "Metal", "Metal", "Roof", false);
        if k.m.near() { let p: Vec<V3> = (0..=4).map(|i| [t[i % 4][0] * 0.995, t[i % 4][1] * 0.995, z + high + 0.45]).collect(); k.rail(&p, 0.6, "Iron") }
        k.area(&t, up);
    }
    chimneys(&mut k, r, roof, top, up > 0);
    if up == 0 { let t = crate::Tray { x0: r[0] + 1.7, y0: r[1] + 0.55, x1: r[2] - 0.55, y1: r[3] - 1.7, z: roof + 0.02 }; if t.x1 - t.x0 > 2.0 && t.y1 - t.y0 > 2.0 { k.info.trays.push(t) } }
    if k.info.trays.is_empty() { k.info.eaves = k.z(n) }
    k.info
}
/// Where the brick bays of a street front are: at its ends, and between its balconies on a long one.
fn marks(s: &Side) -> Vec<V2> {
    if !s.street() || s.l < 12.4 { return vec![] }
    let n = ((s.l - BAY) / (BAY + 8.8)).round().max(1.0) as usize;
    let one = (s.l - BAY) / n as f64;
    (0..=n).map(|i| { let u = one * i as f64; [u, if i == n { s.l } else { u + BAY }] }).collect()
}
/// One wall of the outline, some floors of it. `last`: the richer floor under the cornice.
fn wall(k: &mut Kit, s: &Side, b: Bit, z0: f64, f: Range<i32>, last: bool) {
    let (u, z) = (s.span(0.0), [z0, k.z(f.end)]);
    let sash = Win { frame: "Frame", sill: "", over: Over::None, deep: 0.22, ..WIN };
    let rows = k.rows(f.start, f.end, 0.78, 2.72);
    match b {
        Bit::Turn => k.quad(s, "Wall", u, z, 0.0),
        Bit::Bay => {
            // three sashes side by side, under round heads on the last floor
            let c = s.l / 2.0;
            let half = (s.l / 2.0 - 0.62).min(1.62);
            let cols = split(&[[c - half, c + half]], if half < 1.2 { 2 } else { 3 }, 0.20);
            let g = Grid { u, z, cols: &cols, rows: &rows, win: &Win { over: if last { Over::Ring("Stone", 0.20) } else { Over::None }, ..sash }, ..GRID };
            k.arches(s, &g, if last { 0.5 } else { 0.0 });
            if !last && k.m.mid() { for r in &rows { k.quad(s, "Stone", [c - half - 0.14, c + half + 0.14], [r[1], r[1] + 0.26], 0.03) } }
        }
        Bit::Plain if s.street() => {
            // French windows onto the balconies
            let whole = s.e[0] > 0.0 && s.e[1] > 0.0;
            let e = if whole { 0.9 } else { 0.35 };
            let cols = spread(s.l, e, 2.45, 1.30);
            let tall = k.rows(f.start, f.end, 0.14, 2.86);
            let r: Vec<V2> = tall.iter().enumerate().map(|(i, t)| if f.start == 1 && i == 0 { [t[0].max(z0 + 0.12), t[1]] } else { *t }).collect();
            k.windows(s, &Grid { u, z, cols: &cols, rows: &r, win: &Win { panes: Panes::Tee(2), ..sash }, ..GRID });
            k.heads(s, "Stone", &cols, &r, 0.12, 0.24);
            for g in f.clone() { k.ironwork(s, [e * 0.45, s.l - e * 0.45], k.z(g) + if g == 1 { 0.20 } else { 0.10 }, DECK, "Stone", "Iron") }
        }
        Bit::Plain => { let c = spread(s.l, 0.9, 3.2, 1.15); k.windows(s, &Grid { u, z, cols: &c, rows: &rows, win: &sash, ..GRID }); k.heads(s, "Stone", &c, &rows, 0.12, 0.2); k.sills(s, "Stone", &c, &rows) }
    }
    // bands of stone at the sills
    if k.m.mid() && b != Bit::Plain { for g in f.clone() { let y = k.z(g) + 0.60; if y > z0 { if k.m.near() && b == Bit::Bay { k.bx(s, "Stone", s.span(0.06), [0.0, 0.06], [y, y + 0.18], "kb") } else { k.quad(s, "Stone", s.span(0.03), [y, y + 0.18], 0.03) } } } }
}
fn cornice(k: &mut Kit, ss: &[Side], z: f64) -> f64 {
    let y = k.ledge(ss, "Stone", z - 0.36, 0.0, &[[0.16, 0.10], [0.14, 0.18]]);
    if k.m.mid() { for s in ss.iter().filter(|s| s.street() && s.l > 1.5) {
        let (a, b) = (s.u0(0.1) + 0.16, s.u1(0.1) - 0.16);
        let n = ((b - a) / k.m.pick(0.66, 1.32, 1.0)).round().max(1.0) as usize;
        let at: Vec<f64> = (0..n).map(|i| a + (i as f64 + 0.5) * (b - a) / n as f64).collect();
        k.row(s, "Stone", &at, 0.04, y, [0.24, 0.34, 0.34]);
    } }
    k.ledge(ss, "Stone", y + 0.34, 0.0, &[[0.14, 0.52], [0.18, 0.66]])
}
/// Chimneys along the backs, two or three to a side.
fn chimneys(k: &mut Kit, r: [f64; 4], roof: f64, top: f64, high: bool) {
    let y = top + if high { 4.6 } else { 3.3 };
    for (i, s) in sides(&block(r, 0.0)).iter().enumerate().filter(|s| !s.1.street()) {
        let n = (s.l / 11.0).round().clamp(1.0, 5.0) as usize;
        for j in 0..n { let p = s.p(s.l * (j as f64 + 0.5) / n as f64, -0.72); k.chimney("Wall", "Stone", p, if i % 2 == 0 { [0.95, 0.42] } else { [0.42, 0.95] }, [roof, y]) }
    }
}
/// The street level: a pale front with tall windows and an awning over the door, shops, or a row of cafe awnings.
fn street(k: &mut Kit, ss: &[Side], ground: u8) {
    let win = Win { panes: Panes::Tee(2), frame: "Door", deep: 0.30, sill: "Stone", ..WIN };
    let door = Entry { wide: 2.5, head: 0.9, frame: "Door", stone: "Stone", cover: if ground == 1 { Cover::Cloth("Canopy") } else { Cover::Metal("Door") }, lamps: true, ..ENTRY };
    let shop = Shop { frame: "Door", awning: if ground == 3 { "Awning" } else { "" }, ..SHOP };
    let g = match ground {
        1 => Street { bay: 0.0, entry: door, win: &win, win_wide: 1.6, back: 2.6, end: 0.7, head: 0.8, sill: 0.95, ..STREET },
        2 => Street { bay: 4.6, pier: 0.62, end: 0.6, shop: &shop, entry: Entry { stone: "", lamps: false, ..door }, win: &win, ..STREET },
        _ => Street { bay: 3.4, pier: 0.55, end: 0.6, shop: &shop, arch: 0.18, entry: Entry { stone: "", lamps: false, ..door }, win: &win, ..STREET },
    };
    k.street(ss, &g, GH - 0.24, 0.0);
    // the plinth
    if ground == 1 && k.m.mid() { for s in ss.iter().filter(|s| !s.main()) { k.bx(s, "Foot", s.span(0.06), [0.0, 0.06], [0.0, 0.6], "kb") } }
}
