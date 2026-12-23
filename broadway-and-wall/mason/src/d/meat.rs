//! MARKET ROW, after the rebuilt market houses of Gansevoort Street, New York, 2010s: old and new brick, some of it painted,
//! windows under flat arches, tall dark steel shopfronts, and a steel canopy that hangs on rods along both streets.
//! Shapes: the brick block; a top floor of steel and glass set back; the street corner in steel and glass.
use crate::kit::*;
use crate::mesh::*;
use crate::{Board, Info, Lot};

const GH: f64 = 5.4;
const FL: f64 = 4.0;
/// a window from its floor: sill, head, and how much its arch rises
const SILL: f64 = 0.80;
const TOP: f64 = 3.25;
const RISE: f64 = 0.30;
/// the head of the shopfronts, the canopy over them (from, to, how far out)
const HEAD: f64 = 3.72;
const DECK: V2 = [3.86, 4.24];
const OUT: f64 = 1.95;
/// a house of the row
const HOUSE: f64 = 8.2;
/// the steel corner of shape 3: how far it stands out, and how far it rises over the brick parapet
const PROUD: f64 = 0.47;
const OVER: f64 = 0.95;
/// their bricks, counted from the street corner
const BRICKS: [&str; 7] = ["Wall", "Paint", "New", "Wall", "New", "Paint", "New"];

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (hw, hd, n) = (lot.w / 2.0 - 0.5, lot.d / 2.0 - 0.5, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let up = if lot.shape == 2 && n >= 2 { if n >= 6 { 2 } else { 1 } } else { 0 };
    let main = n - up;
    let ring = block([-hw, -hd, hw, hd], 0.0);
    let ss = sides(&ring);
    let roof = k.z(main);
    // over a single floor the wall goes on for a while before its cornice begins
    let crest = roof + if main == 1 { 0.38 } else { -0.34 };
    for s in &ss { if s.street() { front(&mut k, s, lot, main, crest) } else { back(&mut k, s, main) } }
    let top = crown(&mut k, &if lot.shape == 3 { ss.iter().map(|s| if !s.street() { *s } else if s.main() { s.part(0.0, s.l - corner(s)) } else { s.part(corner(s), s.l) }).collect() } else { ss.clone() }, crest);
    k.roof(&ring, roof, top - roof + if up == 1 && main == 1 { 0.15 } else { 0.55 }, "Wall", "Cap", "Roof", lot.shape == 2);
    k.area(&ring, main);
    if lot.shape == 3 { for s in ss.iter().filter(|s| s.street()) { glass_corner(&mut k, s, main, top + 0.55 + OVER) } }
    if lot.shape == 2 {
        // steel posts, large panes, a thin roof that reaches out over them
        let i = (slim * 0.13).clamp(1.3, 3.2);
        let r = block([-hw + i, -hd + i, hw - i, hd - i], 0.0);
        let ss = sides(&r);
        let z1 = if up > 0 { k.z(n) } else { roof + 3.1 };
        for s in &ss {
            let cols = spread(s.l, 0.25, 2.3, 2.05);
            let rows = if up > 0 { k.rows(main, n, 0.25, 3.45) } else { vec![[roof + 0.25, z1 - 0.45]] };
            k.grid(s, &Grid { mat: "Iron", u: s.span(0.0), z: [roof, z1], cols: &cols, rows: &rows, win: &Win { panes: Panes::Tee(2), frame: "Iron", deep: 0.14, ..WIN }, ..GRID });
            let n = (s.l / 4.6).round().max(1.0);
            for i in 0..=n as usize { let u = cl(s.l * i as f64 / n, 0.1, s.l - 0.1); k.bx(s, "Iron", [u - 0.06, u + 0.06], [0.72, 0.84], [roof, z1], "tb") }
        }
        k.steps(&ss, "Deck", z1 - 0.08, 0.0, &[[0.20, 1.0]]);
        k.strip(&ss[0], "Iron", None, 0.0, 1.0, z1 - 0.085, false);
        k.strip(&ss[1], "Iron", None, 0.0, 1.0, z1 - 0.085, false);
        k.roof(&r, z1, 0.06, "Iron", "Deck", "Roof", false);
        k.area(&r, up);
    }
    k.info
}
/// How much of a street the steel corner takes.
fn corner(s: &Side) -> f64 { if s.l < 9.0 { s.l * 0.5 } else { (s.l * 0.3).clamp(4.6, 7.0) } }
/// The houses of a front: from where to where, and their numbers from the street corner.
fn houses(s: &Side, shape: u8) -> Vec<(V2, usize)> {
    let c = if shape == 3 { corner(s) } else { 0.0 };
    let n = ((s.l - c) / HOUSE).round().max(1.0) as usize;
    let one = (s.l - c) / n as f64;
    let from = if s.main() { 0.0 } else { c };
    (0..n).map(|i| ([from + one * i as f64, from + one * (i + 1) as f64], if s.main() { n - 1 - i } else { i } + (shape == 3) as usize)).collect()
}
/// Windows with segment heads; from afar flat ones, as high as the arch is on average.
fn arched(k: &mut Kit, s: &Side, g: &Grid) {
    if !k.m.near() { let rows: Vec<V2> = g.rows.iter().map(|r| [r[0], r[1] - RISE * 0.33]).collect(); k.grid(s, &Grid { rows: &rows, ..*g }); return }
    let holes: Vec<Hole> = g.cols.iter().flat_map(|c| g.rows.iter().map(|r| Hole { u: *c, z: *r, arch: RISE })).collect();
    k.panel(s, g.mat, g.u, g.z, g.w, &holes);
    for h in &holes { k.win(s, h, g.w, g.mat, g.win) }
}
fn front(k: &mut Kit, s: &Side, lot: Lot, main: i32, crest: f64) {
    let (hs, roof) = (houses(s, lot.shape), k.z(main));
    let door = if s.main() && lot.floors > 1 { hs.len() / 2 } else { usize::MAX };
    for (i, (u, j)) in hs.iter().enumerate() {
        let part = s.part(u[0], u[1]);
        // (a tall building keeps to one brick beside the painted houses, or its fronts turn into stripes)
        let mat = match BRICKS[j % 7] { "New" if main > 5 => "Wall", m => m };
        street(k, &part, lot, mat, *j, i == door, hs.len() == 1);
        let win = Win { panes: Panes::Tee(2), deep: 0.24, bar: 0.08, sill: "Stone", over: Over::Ring(if mat == "Paint" { "Stone" } else { "Ring" }, 0.26), ..WIN };
        arched(k, &part, &Grid { mat, u: part.span(0.0), z: [GH, roof], cols: &spread(part.l, 0.55, 2.55, 1.66), rows: &k.rows(1, main, SILL, TOP), win: &win, ..GRID });
        if mat != "Wall" && crest > roof { k.quad(&part, mat, part.span(0.0), [roof, crest + 0.04], 0.03) }
        // a flat pier where one house ends and the next begins, and stone feet
        if i > 0 {
            k.pier(s, "Wall", [u[0] - 0.24, u[0] + 0.24], [0.0, 0.14], [0.0, crest], true);
            k.bx(s, "Stone", [u[0] - 0.28, u[0] + 0.28], [0.0, 0.19], [0.0, 0.55], "kb");
        }
        for e in [[u[0] - 0.05, u[0] + 0.62], [u[1] - 0.62, u[1] + 0.05]] { k.bx(s, "Stone", e, [0.0, 0.05], [0.0, 0.55], "kb") }
    }
    canopy(k, s, lot.shape, &hs);
}
/// The street floor of one house: a tall steel shopfront, two loading doors, or a café that opens to the pavement.
/// `only`: the front has no other house, so its loading door stands beside the shop.
fn street(k: &mut Kit, s: &Side, lot: Lot, mat: &str, j: usize, stairs: bool, only: bool) {
    let (mut a, b) = (0.62, s.l - 0.62);
    let mut holes: Vec<(Hole, u8)> = vec![];
    if stairs { let e = 1.7f64.min((b - a) * 0.4); holes.push((hole([a, a + e], 0.0, 3.30), 0)); a += e + 0.40 }
    match lot.ground {
        2 if only && b - a > 5.0 => { let c = a + (b - a) * 0.54; holes.push((hole([a, c - 0.30], 0.0, HEAD), 1)); holes.push((hole([c + 0.30, b], 0.0, HEAD - 0.1), 2)) }
        2 if only => holes.push((hole([a, b], 0.0, HEAD - 0.1), 2)),
        2 if j % 2 == 1 && b - a > 4.6 => { let c = (a + b) / 2.0; for u in [[a, c - 0.30], [c + 0.30, b]] { holes.push((hole(u, 0.0, HEAD - 0.1), 2)) } }
        2 if j % 2 == 1 => holes.push((hole([a, b], 0.0, HEAD - 0.1), 2)),
        3 => holes.push((hole([a, b], 0.0, HEAD), 3)),
        _ => holes.push((hole([a, b], 0.0, HEAD), 1)),
    }
    let all: Vec<Hole> = holes.iter().map(|h| h.0).collect();
    // lights over the canopy, in step with the house
    let lights = Win { panes: Panes::Leaves(4), deep: 0.18, frame: "Iron", bar: 0.06, ..WIN };
    let over = hole([0.62, s.l - 0.62], 4.40, 5.02);
    k.panel(s, mat, s.span(0.0), [0.0, 4.30], 0.0, &all);
    k.grid(s, &Grid { mat, u: s.span(0.0), z: [4.30, GH], cols: &[over.u], rows: &[over.z], win: &lights, ..GRID });
    let shop = Shop { board: "", frame: "Iron", foot: "Iron", deep: 0.30, pane: 1.25, ..SHOP };
    for (h, kind) in holes.iter() {
        match kind {
            0 => { let at = k.info.doors.len(); k.entrance(s, h, 0.0, mat, &Entry { wide: h.w(), ..ENTRY }); first(k, at) }
            1 => k.shop(s, h, 0.0, mat, &shop, Some(0.5)),
            2 => shutter(k, s, h, mat),
            _ => cafe(k, s, h, mat),
        }
    }
}
/// The way in to the floors above is the building's first door, whatever was drawn before it.
fn first(k: &mut Kit, at: usize) { if at < k.info.doors.len() { k.info.doors[..=at].rotate_right(1) } }
/// A loading door: a steel shutter in a deep hole, a steel plate before it.
fn shutter(k: &mut Kit, s: &Side, h: &Hole, wall: &str) {
    let ([a, b], top, back) = (h.u, h.z[1], -0.35);
    let q = |u: f64, o: f64, z: f64| s.at(u, o, z);
    k.info.doors.push(s.p(h.mid(), 0.0));
    let past = if k.m.mid() { 0.0 } else { 0.35 };
    k.quad(s, "Door", [a - past, b + past], [-past, top + past], back);
    if !k.m.mid() { return }
    k.m.quad(wall, q(a, 0.0, 0.0), q(a, back, 0.0), q(a, back, top), q(a, 0.0, top));
    k.m.quad(wall, q(b, back, 0.0), q(b, 0.0, 0.0), q(b, 0.0, top), q(b, back, top));
    k.m.quad(wall, q(a, back, top), q(b, back, top), q(b, 0.0, top), q(a, 0.0, top));
    if !k.m.near() { return }
    for i in 1..12 { let z = top * i as f64 / 12.0; k.quad(s, "Slat", [a + 0.08, b - 0.08], [z - 0.02, z + 0.02], back + 0.02) }
    for u in [a + 0.05, b - 0.05] { k.bx(s, "Iron", [u - 0.05, u + 0.05], [back, back + 0.10], [0.0, top], "kbt") }
    k.bx(s, "Iron", [a, b], [0.0, 0.05], [top, top + 0.22], "k");
}
/// Glass doors that fold away: the lit room behind them, tables under the canopy.
fn cafe(k: &mut Kit, s: &Side, h: &Hole, wall: &str) {
    let ([a, b], top, back, bar) = (h.u, h.z[1], -0.20, 2.80);
    let q = |u: f64, o: f64, z: f64| s.at(u, o, z);
    k.info.doors.push(s.p(h.mid(), 0.0));
    if !k.m.mid() { k.pane(s, "Shop", [a - 0.3, b + 0.3], [-0.3, top + 0.3], back, 0.0); return }
    k.m.quad(wall, q(a, 0.0, 0.0), q(a, back, 0.0), q(a, back, top), q(a, 0.0, top));
    k.m.quad(wall, q(b, back, 0.0), q(b, 0.0, 0.0), q(b, 0.0, top), q(b, back, top));
    k.m.quad(wall, q(a, back, top), q(b, back, top), q(b, 0.0, top), q(a, 0.0, top));
    k.pane(s, "Shop", [a, b], [bar, top], back, 0.0);
    k.bx(s, "Iron", [a, b], [back, back + 0.08], [bar - 0.07, bar + 0.07], "k");
    // two leaves stand shut at each side, the rest are open
    let e = (h.w() * 0.18).clamp(0.6, 1.5);
    let (c, d, deep) = (a + e, b - e, back - 1.7);
    for (u0, u1) in [(a, c), (d, b)] {
        k.pane(s, "Shop", [u0, u1], [0.0, bar], back, 0.0);
        if k.m.near() { for t in [0.0, 0.5, 1.0] { let u = cl(u0 + (u1 - u0) * t, u0 + 0.04, u1 - 0.04); k.bx(s, "Iron", [u - 0.04, u + 0.04], [back, back + 0.06], [0.0, bar], "kbt") } k.quad(s, "Iron", [u0, u1], [0.0, 0.30], back + 0.03) }
    }
    k.m.quad("Room", q(c, back, 0.0), q(c, deep, 0.0), q(c, deep, bar), q(c, back, bar));
    k.m.quad("Room", q(d, deep, 0.0), q(d, back, 0.0), q(d, back, bar), q(d, deep, bar));
    k.m.quad("Room", q(c, deep, bar), q(d, deep, bar), q(d, back, bar), q(c, back, bar));
    k.m.quad("Floor", q(c, back, 0.02), q(d, back, 0.02), q(d, deep, 0.02), q(c, deep, 0.02));
    k.quad(s, "Room", [c, d], [0.0, bar], deep);
    if !k.m.near() { return }
    k.bx(s, "Wood", [c + 0.3, d - 0.3], [deep, deep + 0.5], [0.0, 1.05], "kb");
    for t in [0.2, 0.4, 0.6, 0.8] { let u = c + (d - c) * t; k.bx(s, "Glow", [u - 0.10, u + 0.10], [deep + 0.3, deep + 0.50], [2.05, 2.25], "") }
    let n = (h.w() / 2.2).floor().max(1.0);
    for i in 0..n as usize { table(k, s, a + h.w() * (i as f64 + 0.5) / n, 0.95) }
}
fn table(k: &mut Kit, s: &Side, u: f64, w: f64) {
    k.bx(s, "Wood", [u - 0.32, u + 0.32], [w - 0.32, w + 0.32], [0.70, 0.74], "");
    k.bx(s, "Iron", [u - 0.03, u + 0.03], [w - 0.03, w + 0.03], [0.0, 0.70], "tb");
    for e in [-1.0, 1.0] {
        let c = u + e * 0.60;
        k.bx(s, "Iron", [c - 0.2, c + 0.2], [w - 0.2, w + 0.2], [0.42, 0.46], "");
        for (x, z) in [(0.18, 0.88), (-0.18, 0.42)] { k.bx(s, "Iron", [c + e * x - 0.02, c + e * x + 0.02], [w - 0.2, w + 0.2], [0.0, z], "b") }
    }
}
/// The canopy: a steel deck in a deep frame, ribs under it, rods up to the wall, and on its edge the tenants' names.
fn canopy(k: &mut Kit, s: &Side, shape: u8, hs: &[(V2, usize)]) {
    let w = [0.0, OUT];
    let u = if s.main() { [0.12, s.u1(OUT)] } else { [s.u0(OUT), s.l - 0.12] };
    k.bx(s, "Iron", u, w, DECK, "kt");
    k.strip(s, "Deck", Some(u), 0.0, OUT, DECK[1], true);
    k.bx(s, "Iron", u, [OUT - 0.12, OUT], [DECK[1], DECK[1] + 0.07], "b");
    for (h, _) in hs {
        let c = s.at((h[0] + h[1]) / 2.0, OUT + 0.012, (DECK[0] + DECK[1]) / 2.0);
        k.info.boards.push(Board { x: c[0], y: c[1], z: c[2], face: s.face(), w: (h[1] - h[0] - 1.6).min(5.0), h: 0.32 });
    }
    if !k.m.near() { return }
    // seams of the deck, and the rods, one at every house's end and two between
    let n = (s.l / [1.1, 2.2, 4.4][k.lean as usize]).round() as usize;
    for i in 1..n { let x = s.l * i as f64 / n as f64; k.bx(s, "Deck", [x - 0.03, x + 0.03], [0.0, OUT - 0.12], [DECK[1], DECK[1] + 0.05], "kbf") }
    let mut rods: Vec<V2> = hs.iter().flat_map(|(h, _)| [[h[0], 0.14], [(h[0] + h[1]) / 2.0, 0.0]]).collect();
    if s.main() && shape != 3 { rods.push([s.l, 0.0]) } else if !s.main() { rods.push([s.l, 0.0]) }
    if shape == 3 { let c = corner(s); let from = if s.main() { s.l - c } else { 0.0 }; rods.extend([[from + 0.12, PROUD], [from + c / 2.0, PROUD], [from + c - 0.12, PROUD]]) }
    for r in rods {
        let x = cl(r[0], 0.30, s.l - 0.12);
        k.beam(s.at(x, OUT - 0.18, DECK[1]), s.at(x, r[1], 5.54), 0.055, "Iron");
        k.bx(s, "Iron", [x - 0.13, x + 0.13], [r[1], r[1] + 0.03], [5.40, 5.68], "k");
    }
    k.strip(s, "Glow", Some([u[0] + 0.5, u[1] - 0.5 - if s.main() { OUT } else { 0.0 }]), 0.95, 1.10, DECK[0] - 0.006, false);
}
/// The corner in steel and glass, from the pavement to over the roof.
fn glass_corner(k: &mut Kit, s: &Side, main: i32, top: f64) {
    let (c, w, m) = (corner(s), PROUD, s.main());
    let part = if m { s.part(s.l - c, s.l) } else { s.part(0.0, c) };
    let (end, roof) = (part.span(w), k.z(main));
    let n = (c / 2.0).round().max(1.0);
    let e = [end[0] + 0.16, end[1] - 0.16];
    let one = (e[1] - e[0]) / n;
    let cols: Vec<V2> = (0..n as usize).map(|i| [e[0] + one * i as f64 + 0.06, e[0] + one * (i + 1) as f64 - 0.06]).collect();
    let win = Win { panes: Panes::Tee(1), frame: "Iron", deep: 0.12, bar: 0.06, ..WIN };
    let mut rows = vec![[DECK[1] + 0.14, GH - 0.10]];
    rows.extend(k.rows(1, main, 0.28, 3.72));
    rows.push([roof + 0.28, top - 0.22]);
    k.grid(&part, &Grid { mat: "Iron", u: end, z: [DECK[1], top], w, cols: &cols, rows: &rows, win: &win, ..GRID });
    let h = hole(e, 0.0, HEAD);
    k.panel(&part, "Iron", end, [0.0, DECK[1]], w, &[h]);
    k.shop(&part, &h, w, "Iron", &Shop { board: "", frame: "Iron", foot: "Iron", deep: 0.2, pane: 1.25, ..SHOP }, Some(if m { 0.8 } else { 0.2 }));
    // its free edge, and its back and cap over the roof
    let q = |o: f64, z: f64| part.at(if m { 0.0 } else { c }, o, z);
    if m { k.m.quad("Iron", q(-0.4, 0.0), q(w, 0.0), q(w, top), q(-0.4, top)) } else { k.m.quad("Iron", q(w, 0.0), q(-0.4, 0.0), q(-0.4, top), q(w, top)) }
    let u = if m { [0.0, c - 0.4] } else { [0.4, c] };
    k.m.quad("Iron", part.at(u[1], -0.4, roof), part.at(u[0], -0.4, roof), part.at(u[0], -0.4, top), part.at(u[1], -0.4, top));
    k.bx(&part, "Cap", if m { [-0.05, end[1] + 0.05] } else { [end[0] - 0.05, c + 0.05] }, [-0.45, w + 0.06], [top, top + 0.12], "");
}
fn back(k: &mut Kit, s: &Side, main: i32) {
    let mut rows = vec![[1.6, 3.6]];
    rows.extend(k.rows(1, main, 0.95, 3.0));
    k.grid(s, &Grid { mat: "Rear", u: s.span(0.0), z: [0.0, k.z(main)], cols: &spread(s.l, 1.4, 3.8, 1.4), rows: &rows, win: &Win { sill: "Stone", over: Over::Lintel("Stone", 0.2), ..WIN }, ..GRID });
}
/// The brick cornice: a course of stone, a row of corbels, then course over course of brick, each further out.
fn crown(k: &mut Kit, ss: &[Side], z: f64) -> f64 {
    let z = k.steps(ss, "Stone", z, 0.0, &[[0.16, 0.10]]);
    if k.m.mid() { for s in ss.iter().filter(|s| s.street()) { let n = (s.l / 0.72).round() as usize; let at: Vec<f64> = (0..n).map(|i| (i as f64 + 0.5) * s.l / n as f64).collect(); k.row(s, "Wall", &at, 0.0, z, [0.32, 0.48, 0.40]) } }
    k.steps(ss, "Wall", z + 0.48, 0.0, &[[0.14, 0.48], [0.16, 0.60], [0.12, 0.70]])
}
