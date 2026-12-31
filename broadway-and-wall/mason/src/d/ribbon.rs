//! RIBBON WINDOW OFFICE, after the Universal Pictures Building, 445 Park Avenue, New York, 1947: smooth bands of limestone
//! with fine grooves, ribbons of steel windows that turn every corner, a street floor of dark granite, in the steps of the
//! zoning law. Shapes: the stepped block; round street corners; a sheer block whose bands stand out over its door, with a taller window on every floor.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 5.0;
const FL: f64 = 3.6;
/// a ribbon from its floor, how far behind the stone it runs, how wide one window in it is, and the bays its piers mark
const SILL: f64 = 1.02;
const HEAD: f64 = 2.98;
const DEEP: f64 = 0.28;
const LIGHT: f64 = 1.45;
const BAY: f64 = 6.2;
const PIER: f64 = 0.85;
/// how much taller the windows over the door are, below and above
const TALL: f64 = 0.14;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.35, lot.d / 2.0 - 0.35, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let set = (slim * 0.095).clamp(1.4, 3.0);
    let each = if n >= 30 { 4 } else if n >= 16 { 2 } else { 1 };
    let tiers: Vec<(i32, i32, f64)> = match lot.shape {
        1 => setbacks(n, slim, if n >= 20 { 0.60 } else { 0.66 }, each, set, 7.5).into_iter().take(4).collect(),
        2 => setbacks(n, slim, 0.80, each, set, 8.5).into_iter().take(3).collect(),
        _ => vec![(0, n, 0.0)],
    };
    let round = if lot.shape == 2 { (slim * 0.20).clamp(1.8, 5.0) } else { 0.0 };
    let base = if tiers[0].1 >= 9 { 2 } else { 1 };
    k.foot(base);
    let last = tiers.len() - 1;
    for (i, &(f0, f1, d)) in tiers.iter().enumerate() {
        let f1 = if i == last { n } else { f1 };
        let q = grow([-hw, -hd, hw, hd], -d);
        let r = (round - d * 0.35).max(1.4);
        // (both ends of the street front and the far end of the side street are round)
        let ring = if round > 0.0 { rounded(q, [r, r, r, 0.0], k.m.pick(6, 4, 3)) } else { block(q, 0.0) };
        let ss = sides(&ring);
        let mut from = f0;
        if i == 0 { foot(&mut k, &ss, q, r * (round > 0.0) as u8 as f64, lot.ground, base); from = base }
        let shaft = if lot.shape == 3 && i == 0 { ss.iter().find(|s| s.main()).filter(|s| s.l > 9.0).map(|s| { let h = (s.l * 0.10).clamp(1.35, 2.3); [s.l / 2.0 - h, s.l / 2.0 + h] }) } else { None };
        ribbons(&mut k, &ss, from, f1, i == 0, shaft);
        let z = k.z(f1);
        let y = k.ledge(&ss, "Edge", z + if i == last { 1.05 } else { 0.72 }, 0.0, &[[0.18, 0.12]]);
        k.roof(&ring, z, y - z - 0.02, "Wall", "Edge", "Roof", i < last);
        if let (Some(u), Some(s)) = (shaft, ss.iter().find(|s| s.main())) { stem(&mut k, s, u, from, f1, y) }
        // a steel rail round the terraces
        if i < last && k.m.near() && k.lean < 2 { let p: Vec<V3> = (0..=ring.len()).map(|j| ss[j % ss.len()].at(0.0, 0.0, y + 0.12)).map(|p| [p[0] * 0.993, p[1] * 0.993, p[2]]).collect(); k.rail(&p, 0.42, "Metal") }
        k.area(&ring, f1 - f0);
    }
    k.info
}
/// it is part of a round corner
fn curved(s: &Side) -> bool { s.o[0].abs() > 0.02 && s.o[1].abs() > 0.02 }

/// Bands of stone and ribbons of windows round one tier, from floor `f0` to `f1`. `shaft`: what a shaft of stone hides of
/// the main front.
fn ribbons(k: &mut Kit, ss: &[Side], f0: i32, f1: i32, first: bool, shaft: Option<V2>) {
    let top = k.z(f1);
    let mut rows = k.rows(f0, f1, SILL, HEAD);
    // (from far above the stone hides the foot of the glass)
    for r in &mut rows { r[0] += k.m.pick(0.0, 0.08, 0.34) }
    let low = if first { k.z(f0) + 0.12 } else { k.z(f0) };
    let deep = k.m.pick(DEEP, DEEP, 0.02);
    let near = k.m.near();
    for s in ss {
        // the stone, with three fine grooves in every band
        let mut y = low;
        for r in rows.iter().map(|r| r[0]).chain([top]) {
            k.quad(s, if k.m.l == 2 { "WallF" } else { "Wall" }, s.span(0.0), [y, r], 0.0);
            if near && r - y > 1.2 { for i in 0..3 { let g = (y + r) / 2.0 - 0.02 + (i as f64 - 1.0) * 0.30; k.quad(s, "Groove", s.span(0.004), [g, g + 0.05], 0.004) } }
            y = r + HEAD - SILL - k.m.pick(0.0, 0.08, 0.34);
        }
        // the ribbon behind it: windows side by side, and a pier of fluted metal at every bay
        let bays = if curved(s) || s.l < 4.0 { 1 } else { (s.l / BAY).round().max(1.0) as usize };
        let one = s.l / bays as f64;
        let mut runs: Vec<V2> = vec![];
        let mut x = if s.e[0] > 0.5 { s.u0(-deep) + 0.08 } else { 0.03 };
        let stop = if s.e[1] > 0.5 { s.u1(-deep) - 0.08 } else { s.l - 0.03 };
        for i in 1..=bays { let c = one * i as f64; let e = if i == bays { stop } else { c - PIER / 2.0 }; runs.push([x, e]); x = c + PIER / 2.0 }
        let cols: Vec<V2> = runs.iter().flat_map(|r| split(&[*r], ((r[1] - r[0]) / LIGHT).round().max(1.0) as usize, 0.09))
            // (the windows run on to the bay over the door, whatever of them it hides)
            .flat_map(|c| match shaft { Some(u) if s.main() => vec![[c[0], c[1].min(u[0])], [c[0].max(u[1]), c[1]]].into_iter().filter(|c| c[1] - c[0] > 0.3).collect(), _ => vec![c] }).collect();
        let win = Win { panes: Panes::One, frame: "Metal", deep: k.m.pick(0.07, 0.05, 0.02), bar: 0.05, ..WIN };
        if !near { k.grid(s, &Grid { mat: "Metal", u: s.span(-deep), z: [low, top], w: -deep, cols: &cols, rows: &rows, win: &win, ..GRID }); if k.m.l == 1 { for r in &rows { k.strip(s, "Edge", None, -deep, 0.0, r[0], true); k.strip(s, "Wall", None, -deep, 0.0, r[1], false) } } continue }
        for (f, r) in rows.iter().enumerate() {
            k.strip(s, "Edge", None, -deep - 0.06, 0.0, r[0], true);
            k.strip(s, "Wall", None, -deep - 0.06, 0.0, r[1], false);
            for c in &cols { k.next(); k.pane(s, "Glass", [c[0] - 0.05, c[1] + 0.05], *r, -deep - 0.05, 0.0) }
            // the posts between two windows, broad ones at the bays
            let mut x = s.u0(-deep);
            for c in cols.iter().copied().chain([[s.u1(-deep); 2]]) {
                let u = [x, c[0]];
                x = c[1];
                if u[1] - u[0] < 0.01 { continue }
                let wide = u[1] - u[0] > 0.5;
                if k.lean < 2 || wide { k.bx(s, "Metal", u, [-deep - 0.06, -deep + if wide { 0.08 } else { 0.0 }], *r, "ktb") } else { k.quad(s, "Metal", u, *r, -deep) }
                if wide && u[1] - u[0] < 1.2 { for i in 1..4 { let v = u[0] + (u[1] - u[0]) * i as f64 / 4.0; k.quad(s, "Granite", [v - 0.03, v + 0.03], *r, -deep + 0.086) } }
            }
            // rails of steel, one low bar that opens, and a thin sill and head that stand out of the stone
            let u = s.span(-deep);
            for z in [[r[0], r[0] + 0.07], [r[0] + 0.55, r[0] + 0.60], [r[1] - 0.07, r[1]]] { k.quad(s, "Metal", u, z, -deep + 0.004) }
            let _ = f;
            for (y, h) in [(r[0] - 0.08, 0.08), (r[1], 0.07)] { k.quad(s, "Edge", s.span(0.06), [y, y + h], 0.06); k.strip(s, "Edge", None, 0.0, 0.06, y + h, true); if y < 14.0 { k.strip(s, "Edge", None, 0.0, 0.06, y, false) } }
        }
    }
}
/// The bay over the door, up past the parapet: the bands of the wall run across it, told apart by how far it stands out, and a
/// window or two to a floor, a little taller than the ribbons.
fn stem(k: &mut Kit, s: &Side, u: V2, f0: i32, f1: i32, top: f64) {
    let (w, z) = (0.42, [k.z(f0) + 0.14, top + 1.5]);
    let c = (u[0] + u[1]) / 2.0;
    let g = Side { e: [0.0; 2], ..*s };
    let half = (u[1] - u[0]) * 0.5 - 0.40;
    let wall = if k.m.l == 2 { "WallF" } else { "Wall" };
    let rows = k.rows(f0, f1, SILL - TALL, HEAD + TALL);
    let cols = split(&[[c - half, c + half]], if half > 1.1 { 2 } else { 1 }, 0.22);
    k.windows(&g, &Grid { mat: wall, u, z, w, cols: &cols, rows: &rows, win: &Win { panes: Panes::One, frame: "Metal", deep: 0.24, bar: 0.06, ..WIN }, ..GRID });
    // its sides, and its back over the roof
    k.bx(&g, wall, u, [-0.5, w], z, "ftb");
    k.bx(&g, "Edge", [u[0] - 0.08, u[1] + 0.08], [-0.58, w + 0.08], [z[1], z[1] + 0.2], "");
    if !k.m.near() { return }
    // the three grooves of every band and its thin edges run on across it
    for p in rows.windows(2) { let c = (p[0][1] + p[1][0]) / 2.0 - 0.02; for i in 0..3 { let y = c + (i as f64 - 1.0) * 0.30; k.quad(&g, "Groove", u, [y, y + 0.05], w + 0.004) } }
    for r in &rows { for (y, h) in [(r[0] - 0.08, 0.08), (r[1], 0.07)] { k.bx(&g, "Edge", [u[0] - 0.04, u[1] + 0.04], [w - 0.05, w + 0.06], [y, y + h], if y < 14.0 { "k" } else { "kb" }) } }
}
/// The street floor, and in a tall building the floor over it: dark granite and steel with a lobby, shops, or a covered walk.
fn foot(k: &mut Kit, ss: &[Side], q: [f64; 4], round: f64, ground: u8, base: i32) {
    let top = k.z(base);
    let shop = Shop { frame: "Steel", foot: "Granite", board: if ground == 1 { "" } else { "Board" }, deep: 0.30, pane: 1.9, ..SHOP };
    let door = Entry { wide: 3.4, head: 1.0, frame: "Steel", ..ENTRY };
    let win = Win { panes: Panes::Leaves(3), frame: "Steel", deep: 0.24, bar: 0.07, ..WIN };
    let back = if ground == 3 { (q[2] - q[0]).min(q[3] - q[1]).clamp(9.0, 24.0) * 0.09 } else { 0.0 };
    let line: Vec<Side> = if ground == 3 { let r = grow(q, -back); sides(&if round > 0.0 { let a = (round - back).max(0.6); rounded(r, [a, a, a, 0.0], k.m.pick(6, 4, 3)) } else { block(r, 0.0) }) } else { ss.to_vec() };
    let high = if ground == 3 { GH - 0.45 } else { GH };
    let g = Street { wall: "Granite", bay: if ground == 1 { 0.0 } else { 6.0 }, pier: 0.7, end: 0.6, head: if ground == 1 { 0.95 } else { 0.6 }, shop: &shop, entry: door, win: &win, win_wide: 3.4, back: 4.6, sill: 0.6, ..STREET };
    for s in &line {
        if curved(s) || s.l < 3.0 {
            // the round corner: glass from end to end
            let h = hole([0.05, s.l - 0.05], if ground == 1 { 0.6 } else { 0.35 }, high - g.head);
            k.panel(s, "Granite", s.span(0.0), [0.0, high], 0.0, &[h]);
            k.win(s, &h, 0.0, "Steel", &Win { panes: Panes::Part(0.78), deep: 0.14, glass: if ground == 1 { win.glass } else { "Shop" }, ..win });
        } else { k.street(&[*s], &g, high, 0.0) }
    }
    if ground == 3 {
        // the floors over the walk rest on steel columns
        k.m.poly("Edge", &ss.iter().rev().map(|s| s.at(0.0, 0.0, high)).collect::<Vec<_>>());
        for s in ss { k.quad(s, "Granite", s.span(0.0), [high, GH], 0.0) }
        for s in ss.iter().filter(|s| s.l > 3.0) { let n = (s.l / 6.0).round().max(1.0); for i in 0..=n as usize { let p = s.p((s.l * i as f64 / n).clamp(0.45, s.l - 0.45), -0.45); k.m.bx("Granite", p[0] - 0.30, p[1] - 0.30, 0.0, p[0] + 0.30, p[1] + 0.30, high, "tb") } }
    } else if let Some(s) = ss.iter().find(|s| s.main()) {
        let c = s.l / 2.0;
        let half = (s.l * 0.4).min(5.4);
        if ground == 1 { k.marquee(s, [c - half, c + half], 0.0, 3.55, 1.5, 0.26, "Steel") }
    }
    if base > 1 {
        k.ledge(ss, "Steel", GH, 0.0, &[[0.14, 0.14]]);
        for s in ss {
            let n = (s.l / 2.4).round().max(1.0) as usize;
            let cols = split(&[[0.30f64.min(s.l * 0.2), s.l - 0.30f64.min(s.l * 0.2)]], n, 0.28);
            k.windows(s, &Grid { mat: "Granite", u: s.span(0.0), z: [GH, top], cols: &cols, rows: &k.rows(1, base, 0.72, 3.0), win: &Win { panes: if n > 1 { Panes::Leaves(2) } else { Panes::One }, ..win }, ..GRID });
        }
    }
    // the steel line that closes it
    k.ledge(ss, "Edge", top, 0.0, &[[0.14, 0.18]]);
}
