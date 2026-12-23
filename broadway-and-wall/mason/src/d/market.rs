//! CORNER MARKET, after the brick corner stores of Brooklyn and Queens, 1920s: wide shop windows between brick piers, one long
//! dark sign band with lamps over it, striped awnings, a parapet with brick panels and a stone coping. Shapes: an even
//! parapet over the long band; stepped gables over a cut corner and the middle; a glazed lantern along the roof.
use crate::kit::*;
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};

const GH: f64 = 5.4;
const FL: f64 = 3.8;
/// the head of the shop windows, the sign band over them, and how far that stands out
const HEAD: f64 = 3.70;
const BAND: V2 = [3.94, 4.90];
const OUT: f64 = 0.40;
/// a bay of a front; a pier, and how far it stands out
const BAY: f64 = 6.2;
const PIER: f64 = 0.90;
const RIB: f64 = 0.26;
/// the parapet over the roof
const HIGH: f64 = 1.75;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (hw, hd, n) = (lot.w / 2.0 - 0.5, lot.d / 2.0 - 0.5, lot.floors as i32);
    let ring = block([-hw, -hd, hw, hd], if lot.shape == 2 { (lot.w.min(lot.d) * 0.2).clamp(1.6, 3.4) } else { 0.0 });
    let ss = sides(&ring);
    let roof = k.z(n);
    for s in &ss { if s.street() { front(&mut k, s, lot, roof) } else { back(&mut k, s, roof) } }
    // corbelled bricks and a stone coping all round
    if k.m.near() && k.lean < 2 { for s in ss.iter().filter(|s| s.street()) { for u in bays(s) { let q = ((u[1] - u[0]) / 0.46).round(); let at: Vec<f64> = (0..q as usize).map(|i| u[0] + (u[1] - u[0]) * (i as f64 + 0.5) / q).collect(); k.row(s, "Wall", &at, 0.0, roof + HIGH - 0.50, [0.23, 0.22, 0.13]) } } }
    let top = k.steps(&ss, "Cap", roof + HIGH - 0.28, 0.0, &[[0.10, 0.15], [0.18, 0.27]]);
    k.roof(&ring, roof, top - roof + 0.02, "Wall", "Cap", "Roof", lot.shape == 3);
    k.area(&ring, n);
    for s in ss.iter().filter(|s| s.street()) {
        let high = marked(s, lot.shape);
        if lot.shape != 2 { for u in piers(s) { if !high.iter().any(|h| u[0] > h[0] && u[1] < h[1]) { cap(&mut k, s, u, top) } } }
        for u in high { if lot.shape == 2 { gable(&mut k, s, u, top) } else { rise(&mut k, s, u, top, 0.66) } }
    }
    if lot.shape == 3 { lantern(&mut k, [-hw, -hd, hw, hd], roof) }
    k.info
}
/// The openings of a street front between its piers.
fn bays(s: &Side) -> Vec<V2> {
    if s.cut() { let e = (s.l * 0.13).max(0.3); return vec![[e, s.l - e]] }
    let n = round_even((s.l - PIER) / BAY).max(1.0);
    let b = (s.l - PIER) / n;
    (0..n as usize).map(|i| [PIER + b * i as f64, b * (i + 1) as f64]).collect()
}
/// The piers beside them.
fn piers(s: &Side) -> Vec<V2> {
    let b = bays(s);
    (0..=b.len()).map(|i| [if i == 0 { 0.0 } else { b[i - 1][1] }, if i == b.len() { s.l } else { b[i][0] }]).collect()
}
/// Where the parapet stands higher: over the middle, on a long front over its ends and quarters too, and over a cut corner.
fn marked(s: &Side, shape: u8) -> Vec<V2> {
    let b = bays(s);
    let n = b.len();
    if s.cut() { return vec![[0.05, s.l - 0.05]] }
    if n < 3 || shape == 3 { return vec![] }
    let over = |i: usize, j: usize| [b[i][0] - 0.02, b[j][1] + 0.02];
    let m = 1 + (n % 2 == 0) as usize;
    let mut v = vec![over((n - m) / 2, (n - m) / 2 + m - 1)];
    if n >= 8 && shape == 1 { v.push(over(0, 0)); v.push(over(n - 1, n - 1)) }
    if n >= 15 { for i in [n / 4, n - 1 - n / 4] { v.push(over(i, i)) } }
    v
}
/// A pier in front of a wall; one at a corner of the building goes round it.
fn rib(k: &mut Kit, s: &Side, mat: &str, u: V2, w: V2, z: V2) {
    let (l, r) = (u[0] < 0.01, u[1] > s.l - 0.01);
    if !l && !r { k.pier(s, mat, u, w, z, true); return }
    let past = [if l { s.u0(w[1]) } else { u[0] }, if r { s.u1(w[1]) } else { u[1] }];
    k.quad(s, mat, past, z, w[1]);
    k.strip(s, mat, Some(past), w[0], w[1], z[1], true);
    if !k.m.mid() { return }
    let q = |u: f64, o: f64, z: f64| s.at(u, o, z);
    if !r { k.m.quad(mat, q(u[1], w[1], z[0]), q(u[1], w[0], z[0]), q(u[1], w[0], z[1]), q(u[1], w[1], z[1])) }
    if !l { k.m.quad(mat, q(u[0], w[0], z[0]), q(u[0], w[1], z[0]), q(u[0], w[1], z[1]), q(u[0], w[0], z[1])) }
}
fn front(k: &mut Kit, s: &Side, lot: Lot, roof: f64) {
    let (b, n) = (bays(s), lot.floors as i32);
    street(k, s, lot, &b);
    // wide windows over the shops
    if n > 1 {
        let cols: Vec<V2> = b.iter().map(|u| [u[0] + 0.34, u[1] - 0.34]).collect();
        let win = Win { panes: Panes::Tee(((cols[0][1] - cols[0][0]) / 1.15).round().max(2.0) as u8), deep: 0.28, bar: 0.09, sill: "Stone", over: Over::Lintel("Stone", 0.24), ..WIN };
        k.grid(s, &Grid { u: s.span(0.0), z: [GH, roof], cols: &cols, rows: &k.rows(1, n, 0.80, 3.0), win: &win, apron: "Panel", ..GRID });
    }
    for u in piers(s) {
        rib(k, s, "Wall", u, [0.0, RIB], [0.0, roof + HIGH - 0.28]);
        rib(k, s, "Stone", u, [RIB, RIB + 0.05], [0.0, 0.62]);
    }
    if n > 1 { k.bx(s, "Cap", s.span(RIB + 0.22), [0.0, RIB + 0.22], [roof - 0.30, roof - 0.06], "k"); k.bx(s, "Cap", s.span(RIB + 0.10), [0.0, RIB + 0.10], [roof - 0.42, roof - 0.30], "kt") }
    // the panels of the parapet: patterned brick in a stone frame, with a stone in the middle
    for u in &b {
        let (p, z) = ([u[0] + 0.34, u[1] - 0.34], [roof + 0.22, roof + HIGH - 0.66]);
        k.quad(s, "Panel", p, z, 0.03);
        if !k.m.near() { continue }
        let (e, c, y, r) = (0.09, (p[0] + p[1]) / 2.0, (z[0] + z[1]) / 2.0, 0.32);
        for (a, d) in [(p, [z[0], z[0] + e]), (p, [z[1] - e, z[1]]), ([p[0], p[0] + e], z), ([p[1] - e, p[1]], z)] { k.quad(s, "Stone", a, d, 0.05) }
        let q = [s.at(c - 1.5 * r, 0.05, y), s.at(c, 0.05, y - r), s.at(c + 1.5 * r, 0.05, y), s.at(c, 0.05, y + r)];
        k.m.poly("Stone", &q);
    }
}
/// The street level: a shop to a bay, two small ones, or a café whose glass doors fold open.
fn street(k: &mut Kit, s: &Side, lot: Lot, b: &[V2]) {
    let shop = Shop { board: "", deep: 0.40, pane: 1.8, ..SHOP };
    // the stairs to the floors above have a door of their own beside the middle shop
    let up = if s.main() && lot.floors > 1 { b.len() / 2 } else { usize::MAX };
    let mut holes: Vec<(Hole, u8)> = vec![];
    for (i, u) in b.iter().enumerate() {
        let mut u = *u;
        if i == up { let e = 1.9f64.min((u[1] - u[0]) * 0.42); holes.push((hole([u[0], u[0] + e], 0.0, 3.35), 0)); u[0] += e + 0.42 }
        if lot.ground == 2 && u[1] - u[0] > 4.2 { let c = (u[0] + u[1]) / 2.0; holes.push((hole([u[0], c - 0.17], 0.0, HEAD), 2)); holes.push((hole([c + 0.17, u[1]], 0.0, HEAD), 2)) }
        else { holes.push((hole(u, 0.0, HEAD), if s.cut() { 1 } else { lot.ground })) }
    }
    let only: Vec<Hole> = holes.iter().map(|h| h.0).collect();
    k.panel(s, "Wall", s.span(0.0), [0.0, GH], 0.0, &only);
    // the band: a dark board the whole length, with a moulding over and under it
    k.bx(s, "Board", s.span(OUT), [0.0, OUT], BAND, "k");
    k.bx(s, "Trim", s.span(OUT + 0.16), [0.0, OUT + 0.16], [BAND[1], BAND[1] + 0.15], "k");
    k.bx(s, "Trim", s.span(OUT + 0.05), [0.0, OUT + 0.05], [BAND[0] - 0.08, BAND[0]], "k");
    for (i, (h, kind)) in holes.iter().enumerate() {
        let u = [h.u[0] + 0.05, h.u[1] - 0.05];
        match kind {
            0 => { let at = k.info.doors.len(); k.entrance(s, h, 0.0, "Wall", &Entry { wide: h.w(), ..ENTRY }); first(k, at); continue }
            3 => { cafe(k, s, h); k.awning(s, u, 0.02, HEAD + 0.02, 1.30, 0.34, "Cloth") }
            1 if s.cut() => k.shop(s, h, 0.0, "Wall", &shop, Some(0.5)),
            1 => { k.shop(s, h, 0.0, "Wall", &shop, Some(if i % 2 == 0 { 0.8 } else { 0.2 })); awning(k, s, u, HEAD - 0.02, 1.45, 0.74, "Awning", "Cream", "AwningMix") }
            _ => {
                k.shop(s, h, 0.0, "Wall", &shop, Some(if i % 2 == 0 { 0.95 } else { 0.05 }));
                if i % 3 == 1 { k.awning(s, u, 0.02, HEAD - 0.02, 1.25, 0.70, "Cloth") } else { awning(k, s, u, HEAD - 0.02, 1.25, 0.70, "Awning", "Cream", "AwningMix") }
                if k.m.mid() { k.quad(s, ["Board2", "Board3", "Board"][i % 3], [h.u[0] - 0.02, h.u[1] + 0.02], [BAND[0] + 0.10, BAND[1] - 0.10], OUT + 0.02) }
            }
        }
        let c = s.at(h.mid(), OUT + 0.035, (BAND[0] + BAND[1]) / 2.0);
        k.info.boards.push(Board { x: c[0], y: c[1], z: c[2], face: s.face(), w: (h.w() - 0.4).min(5.0), h: 0.66 });
        if !k.m.near() { continue }
        let n = (h.w() / 2.4).round().max(1.0);
        for i in 0..n as usize { lamp(k, s, h.u[0] + h.w() * (i as f64 + 0.5) / n) }
    }
}
/// The way in to the floors above is the building's first door, whatever was drawn before it.
fn first(k: &mut Kit, at: usize) { if at < k.info.doors.len() { k.info.doors[..=at].rotate_right(1) } }
/// A small lamp on an arm over the band.
fn lamp(k: &mut Kit, s: &Side, u: f64) {
    k.beam(s.at(u, 0.0, 5.32), s.at(u, OUT + 0.44, 5.42), 0.045, "Iron");
    k.bx(s, "Iron", [u - 0.16, u + 0.16], [OUT + 0.28, OUT + 0.60], [5.26, 5.42], "b");
    k.bx(s, "Glow", [u - 0.12, u + 0.12], [OUT + 0.32, OUT + 0.56], [5.20, 5.26], "t");
}
/// A striped awning: from afar its two colours are one.
#[allow(clippy::too_many_arguments)]
fn awning(k: &mut Kit, s: &Side, u: V2, z: f64, out: f64, down: f64, mat: &str, stripe: &str, mix: &str) {
    let w = 0.02;
    if !k.m.near() { k.awning(s, u, w, z, out, down, mix); return }
    k.awning(s, u, w, z, out, down, mat);
    let n = (((u[1] - u[0]) / 0.36).round() as usize) | 1;
    let d = (u[1] - u[0]) / n as f64;
    let (o, y) = (w + out, z - down);
    for i in (1..n).step_by(2) {
        let (a, b) = (u[0] + d * i as f64, u[0] + d * (i + 1) as f64);
        k.m.quad(stripe, s.at(a, o + 0.01, y + 0.012), s.at(b, o + 0.01, y + 0.012), s.at(b, w, z + 0.012), s.at(a, w, z + 0.012));
        k.quad(s, stripe, [a, b], [y - 0.24, y + 0.012], o + 0.01);
    }
}
/// A café front: glass doors that fold to both sides of the bay, the room behind them, tables and tubs before it.
fn cafe(k: &mut Kit, s: &Side, h: &Hole) {
    let ([a, b], top, back) = (h.u, h.z[1], -0.22);
    let bar = 2.75;
    let open = [h.mid() - h.w() * 0.27, h.mid() + h.w() * 0.27];
    k.info.doors.push(s.p(h.mid(), 0.0));
    if !k.m.mid() { k.pane(s, "Shop", [a - 0.3, b + 0.3], [-0.3, top + 0.3], back, 0.0); return }
    let q = |u: f64, o: f64, z: f64| s.at(u, o, z);
    k.m.quad("Wall", q(a, 0.0, 0.0), q(a, back, 0.0), q(a, back, top), q(a, 0.0, top));
    k.m.quad("Wall", q(b, back, 0.0), q(b, 0.0, 0.0), q(b, 0.0, top), q(b, back, top));
    k.m.quad("Wall", q(a, back, top), q(b, back, top), q(b, 0.0, top), q(a, 0.0, top));
    // the lights over the doors, the leaves that are shut, and between them the room
    k.pane(s, "Shop", [a, b], [bar, top], back, 0.0);
    k.bx(s, "Iron", [a, b], [back, back + 0.08], [bar - 0.07, bar + 0.07], "k");
    let deep = back - 1.6;
    for (u0, u1) in [(a, open[0]), (open[1], b)] {
        k.pane(s, "Shop", [u0, u1], [0.0, bar], back, 0.0);
        let n = ((u1 - u0) / 0.75).round().max(1.0) as usize;
        if k.m.near() {
            for i in 0..=n { let u = cl(u0 + (u1 - u0) * i as f64 / n as f64, u0 + 0.04, u1 - 0.04); k.bx(s, "Iron", [u - 0.04, u + 0.04], [back, back + 0.06], [0.0, bar], "kbt") }
            for i in 0..=2 * n { let u = cl(u0 + (u1 - u0) * i as f64 / (2 * n) as f64, u0 + 0.03, u1 - 0.03); k.quad(s, "Iron", [u - 0.03, u + 0.03], [bar, top], back + 0.02) }
            k.quad(s, "Iron", [u0, u1], [0.0, 0.32], back + 0.03);
        }
    }
    let r = |u: f64, o: f64, z: f64| s.at(u, o, z);
    let (c, d) = (open[0], open[1]);
    k.m.quad("Room", r(c, back, 0.0), r(c, deep, 0.0), r(c, deep, bar), r(c, back, bar));
    k.m.quad("Room", r(d, deep, 0.0), r(d, back, 0.0), r(d, back, bar), r(d, deep, bar));
    k.m.quad("Room", r(c, deep, bar), r(d, deep, bar), r(d, back, bar), r(c, back, bar));
    k.m.quad("Floor", r(c, back, 0.02), r(d, back, 0.02), r(d, deep, 0.02), r(c, deep, 0.02));
    k.quad(s, "Room", open, [0.0, bar], deep);
    if !k.m.near() { return }
    // a counter with its lamps, the leaves folded back like a fan
    k.bx(s, "Wood", [c + 0.2, d - 0.2], [deep, deep + 0.5], [0.0, 1.05], "kb");
    for t in [0.25, 0.5, 0.75] { let u = c + (d - c) * t; k.bx(s, "Glow", [u - 0.12, u + 0.12], [deep + 0.3, deep + 0.54], [2.05, 2.25], "") }
    for (u, e) in [(c, 1.0), (d, -1.0)] { for i in 0..2 { let x = u + e * (0.05 + 0.12 * i as f64); k.bx(s, "Iron", [x - 0.03, x + 0.03], [back - 0.66, back + 0.04], [0.02, bar - 0.09], "b") } }
    // two tables, and a tub with a clipped hedge at each side
    for u in [h.mid() - h.w() * 0.30, h.mid() + h.w() * 0.30] { table(k, s, u, 0.85) }
}
fn table(k: &mut Kit, s: &Side, u: f64, w: f64) {
    k.bx(s, "Wood", [u - 0.32, u + 0.32], [w - 0.32, w + 0.32], [0.70, 0.74], "");
    k.bx(s, "Iron", [u - 0.03, u + 0.03], [w - 0.03, w + 0.03], [0.0, 0.70], "tb");
    for e in [-1.0, 1.0] {
        let c = u + e * 0.62;
        k.bx(s, "Iron", [c - 0.2, c + 0.2], [w - 0.2, w + 0.2], [0.42, 0.46], "");
        k.bx(s, "Iron", [c + e * 0.18 - 0.02, c + e * 0.18 + 0.02], [w - 0.2, w + 0.2], [0.0, 0.88], "b");
        k.bx(s, "Iron", [c - e * 0.18 - 0.02, c - e * 0.18 + 0.02], [w - 0.2, w + 0.2], [0.0, 0.42], "b");
    }
}
fn back(k: &mut Kit, s: &Side, roof: f64) {
    let win = Win { sill: "Stone", ..WIN };
    let mut rows = vec![[1.6, 3.4]];
    rows.extend(k.rows(1, k.n, 0.95, 2.80));
    k.grid(s, &Grid { mat: "Rear", u: s.span(0.0), z: [0.0, roof], cols: &spread(s.l, 1.6, 4.0, 1.5), rows: &rows, win: &win, ..GRID });
    for u in [[0.0, PIER], [s.l - PIER, s.l]] { rib(k, s, "Wall", u, [0.0, RIB], [0.0, roof + HIGH - 0.28]) }
}
/// A piece of parapet that stands higher, with its coping.
fn rise(k: &mut Kit, s: &Side, u: V2, z: f64, h: f64) {
    k.bx(s, "Wall", u, [-0.38, 0.09], [z, z + h], "b");
    k.bx(s, "Cap", [u[0] - 0.09, u[1] + 0.09], [-0.48, 0.20], [z + h, z + h + 0.15], "");
}
/// A block on the parapet over a pier. On the street corner one square block serves both sides.
fn cap(k: &mut Kit, s: &Side, u: V2, z: f64) {
    if u[0] < 0.01 && !s.main() { return }
    let end = s.main() && u[1] > s.l - 0.01;
    let (u, w) = if end { ([u[0] + 0.02, s.l + 0.09], [-PIER + 0.02, 0.09]) } else { ([u[0] + 0.02, u[1] - 0.02], [-0.38, 0.09]) };
    k.bx(s, "Wall", u, w, [z, z + 0.40], "b");
    k.bx(s, "Cap", [u[0] - 0.09, u[1] + 0.09], [w[0] - 0.10, w[1] + 0.11], [z + 0.40, z + 0.55], "");
}
/// A stepped gable with a round stone in it.
fn gable(k: &mut Kit, s: &Side, u: V2, top: f64) {
    let (l, c) = if s.cut() { (u[1] - u[0], (u[0] + u[1]) / 2.0) } else { (u[1] - u[0] + 1.4 * PIER, (u[0] + u[1]) / 2.0) };
    rise(k, s, [c - l / 2.0, c + l / 2.0], top, 0.55);
    rise(k, s, [c - l * 0.34, c + l * 0.34], top + 0.55, 1.34);
    rise(k, s, [c - l * 0.17, c + l * 0.17], top + 1.89, 0.52);
    let r = (l * 0.08).clamp(0.34, 0.50); // (it fits between two copings)
    let n = k.m.pick(20, 10, 6);
    let disc = |r: f64, w: f64| -> Vec<V3> { (0..n).map(|i| { let t = std::f64::consts::TAU * i as f64 / n as f64; s.at(c + t.cos() * r, w, top + 1.30 + t.sin() * r) }).collect() };
    if k.m.mid() { k.m.poly("Stone", &disc(r, 0.12)); if k.m.near() { k.m.poly("Panel", &disc(r * 0.72, 0.14)); k.m.poly("Stone", &disc(r * 0.34, 0.16)) } }
}
/// A glazed lantern along the middle of the roof, and the free strips beside it.
fn lantern(k: &mut Kit, r: [f64; 4], z: f64) {
    let (w, d) = (r[2] - r[0], r[3] - r[1]);
    let wide = (w.min(d) * 0.36).clamp(2.6, 7.5);
    let past = (w.min(d) * 0.16).clamp(1.4, 3.5);
    let q = if w >= d { [r[0] + past, -wide / 2.0, r[2] - past, wide / 2.0] } else { [-wide / 2.0, r[1] + past, wide / 2.0, r[3] - past] };
    let ss = sides(&rect(q[0], q[1], q[2], q[3]));
    let (z0, z1, ridge) = (z + 0.6, z + 2.4, z + 2.5 + wide * 0.24);
    for s in &ss {
        k.quad(s, "Trim", s.span(0.0), [z, z0], 0.0);
        let n = (s.l / 1.5).round().max(2.0);
        let cols = spread(s.l, 0.1, (s.l - 0.2) / n, 1.32);
        k.grid(s, &Grid { mat: "Steel", u: s.span(0.0), z: [z0, z1], cols: &cols, rows: &[[z0 + 0.10, z1 - 0.14]], win: &Win { panes: Panes::One, deep: 0.08, frame: "Steel", bar: 0.05, ..WIN }, ..GRID });
        k.quad(s, "Trim", s.span(0.16), [z1 - 0.08, z1 + 0.10], 0.16);
        k.strip(s, "Trim", None, 0.0, 0.16, z1 - 0.08, false);
        // a slope of glass with its bars, or a gable end
        let (a, b) = (s.at(s.u0(0.16), 0.16, z1 + 0.10), s.at(s.u1(0.16), 0.16, z1 + 0.10));
        if s.l < wide + 0.1 && (w - d).abs() > 0.1 || (w >= d) == (s.o[0].abs() > 0.5) {
            let m = |t: f64, w: f64| { let h = ridge - z1 - 0.10; [s.at(s.l / 2.0 - (wide / 2.0 + 0.16) * t, w, z1 + 0.10 + h * 0.16 * (1.0 - t) / 0.3), s.at(s.l / 2.0 + (wide / 2.0 + 0.16) * t, w, z1 + 0.10 + h * 0.16 * (1.0 - t) / 0.3), s.at(s.l / 2.0, w, z1 + 0.10 + h * (0.16 * (1.0 - t) / 0.3 + t))] };
            k.m.poly("Steel", &m(1.0, 0.16));
            if k.m.mid() { k.m.poly_uv("Glass", &m(0.7, 0.18), &[[0.1, 0.9], [1.5, 0.9], [0.8, 3.4]], [156.8, 60.0]) }
            continue;
        }
        let (c, e) = (s.at(s.l + 0.16, -wide / 2.0, ridge), s.at(-0.16, -wide / 2.0, ridge));
        k.m.quad_uv("Glass", a, b, c, e, [[0.0, 0.8], [1.6 * n, 0.8], [1.6 * n, 3.4], [0.0, 3.4]], [1.6 * n, 60.0]);
        if k.m.mid() { for i in 0..=n as usize {
            let u = (s.l + 0.2) * i as f64 / n - 0.1;
            let t = k.m.pick(0.06, 0.09, 0.0);
            let l = 0.03;
            k.m.quad("Steel", s.at(u - t, 0.17, z1 + 0.10 + l), s.at(u + t, 0.17, z1 + 0.10 + l), s.at(u + t, -wide / 2.0, ridge + l), s.at(u - t, -wide / 2.0, ridge + l));
        } } else {
            // (what the bars cover, as one strip)
            let (up, p, q) = ([0.0, 0.0, 0.06], [0.45, 0.55].map(|t| lerp(a, e, t)), [0.45, 0.55].map(|t| lerp(b, c, t)));
            k.m.quad("Steel", add(p[0], up), add(q[0], up), add(q[1], up), add(p[1], up));
        }
    }
    let (p, t) = if w >= d { ([q[0] - 0.2, 0.0, ridge], [q[2] + 0.2, 0.0, ridge]) } else { ([0.0, q[1] - 0.2, ridge], [0.0, q[3] + 0.2, ridge]) };
    k.beam(p, t, 0.30, "Trim");
    let i = 0.46;
    let free = if w >= d { [[r[0] + i, r[1] + i, r[2] - i, q[1] - 0.3], [r[0] + i, q[3] + 0.3, r[2] - i, r[3] - i]] } else { [[q[2] + 0.3, r[1] + i, r[2] - i, r[3] - i], [r[0] + i, r[1] + i, q[0] - 0.3, r[3] - i]] };
    for f in free { if f[2] - f[0] > 2.0 && f[3] - f[1] > 2.0 { k.info.trays.push(Tray { x0: f[0], y0: f[1], x1: f[2], y1: f[3], z: z + 0.02 }) } }
}
