//! WHITE BRICK APARTMENTS, after Imperial House, East 69th Street, 1961: glazed white brick, three-part windows in long rows
//! that turn every corner, a street level of dark polished granite under a long flat canopy. The street walls fold a little
//! between their pavilions. Shapes: the full block under a dark line; penthouses in steps; balconies at the ends of the fronts.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 4.6;
const FL: f64 = 3.2;
/// a window from the floor: its sill and its head
const SILL: f64 = 0.80;
const HEAD: f64 = 2.62;
/// how far the wall between two pavilions stands back, how wide a corner window is, and how deep a balcony
const FOLD: f64 = 0.75;
const TURN: f64 = 1.9;
const OUT: f64 = 1.30;
const WIDE: Win = Win { panes: Panes::Chicago, deep: 0.30, bar: 0.07, sill: "Sill", ..WIN };

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.3, lot.d / 2.0 - 0.3, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let ring = block([-hw, -hd, hw, hd], 0.0);
    let ss = sides(&ring);
    // the penthouses: up to three tiers, of two floors each on a tall building
    let each = if n >= 20 { 2 } else { 1 };
    let set = (slim * 0.085).clamp(1.2, 2.4);
    let tiers = if lot.shape == 2 { (if n >= 13 { 3 } else if n >= 8 { 2 } else { 1 }).min(((slim - 5.0) / (2.0 * set)) as i32) } else { 0 };
    let main = n - tiers * each;
    let (z, first) = street(&mut k, &ss, lot.ground);
    k.foot(first);
    tier(&mut k, &ring, z, first..main, tiers == 0, lot.shape == 3);
    k.area(&ring, first);
    for i in 1..=tiers {
        let d = set * i as f64;
        let r = block([-hw + d, -hd + d, hw - d, hd - d], 0.0);
        let f = main + (i - 1) * each;
        let z = k.z(f);
        tier(&mut k, &r, z, f..f + each, i == tiers, false);
    }
    k.info
}
/// One tier: its walls and its roof. `last`: the top of the building, else a terrace behind a rail.
fn tier(k: &mut Kit, ring: &[V2], z: f64, f: std::ops::Range<i32>, last: bool, balconies: bool) {
    let ss = sides(ring);
    let roof = k.z(f.end);
    // the lid over the folds: a band of brick that runs straight round the block; under it the last floor is one dark row
    let lid = k.z(f.end - 1) + HEAD + 0.12;
    let row = if last { (k.z(f.end - 1) + 0.40).max(z) } else { lid };
    let mut less = 0.0;
    for s in &ss {
        for (w, kind) in walls(s) {
            if last { wall(k, s, &w, kind, "Panel", [row, lid], f.end - 1..f.end, 0.35, false) }
            wall(k, s, &w, kind, "Wall", [z, row], f.start..f.end - last as i32, 0.0, balconies);
            if kind == 1 {
                k.strip(&w, "Cap", Some([0.0, w.l]), 0.0, FOLD, z, true);
                k.strip(&w, "Wall", Some([0.0, w.l]), 0.0, FOLD, lid, false);
                less += w.l * FOLD;
            }
        }
        k.quad(s, "Wall", s.span(0.0), [lid, roof], 0.0);
    }
    let t = if last { k.steps(&ss, "Edge", roof - 0.34, 0.0, &[[0.24, 0.30], [0.36, 0.72]]) + 0.50 } else { roof + 0.55 };
    k.steps(&ss, "Cap", t, 0.0, &[[0.26, 0.26]]);
    k.roof(ring, roof, t + 0.24 - roof, "Wall", "Cap", "Roof", !last);
    if !last { let p: Vec<V3> = (0..=ss.len()).map(|i| { let s = &ss[i % ss.len()]; s.at(0.17, -0.17, t + 0.30) }).collect(); pipes(k, &p, 0.55) }
    k.area(ring, f.end - f.start);
    k.info.area -= less * (f.end - f.start) as f64;
}
/// The stretches of a street front that stand back.
fn folds(s: &Side) -> Vec<V2> {
    let n = if s.street() { round_even((s.l - 8.0) / 13.4).max(0.0) as usize } else { 0 };
    let r = 5.4;
    let p = (s.l - n as f64 * r) / (n + 1) as f64;
    (0..n).map(|i| { let a = p + i as f64 * (p + r); [a, a + r] }).collect()
}
/// A front as walls: 0 a pavilion, 1 the wall behind, 2 the short walls that join them.
fn walls(s: &Side) -> Vec<(Side, u8)> {
    let (mut v, mut from) = (vec![], 0.0);
    let back = |v: V2| [-v[0], -v[1]];
    for c in folds(s) {
        v.push((Side { a: s.p(from, 0.0), l: c[0] - from, e: [1.0, 1.0], ..*s }, 0));
        v.push((Side { a: s.p(c[0], 0.0), d: back(s.o), o: s.d, l: FOLD, e: [1.0, -1.0] }, 2));
        v.push((Side { a: s.p(c[0], -FOLD), l: c[1] - c[0], e: [-1.0, -1.0], ..*s }, 1));
        v.push((Side { a: s.p(c[1], -FOLD), d: s.o, o: back(s.d), l: FOLD, e: [-1.0, 1.0] }, 2));
        from = c[1];
    }
    v.push((Side { a: s.p(from, 0.0), l: s.l - from, e: [1.0, 1.0], ..*s }, 0));
    v
}
/// where on its front a wall begins
fn at(s: &Side, w: &Side) -> f64 { (w.a[0] - s.a[0]) * s.d[0] + (w.a[1] - s.a[1]) * s.d[1] }
/// The windows of a wall `l` long: one that turns each free corner, and wide ones evenly between.
fn cols(l: f64, turns: [bool; 2], wide: f64, pier: f64) -> Vec<V2> {
    let c = turns.map(|t| if t { TURN.min(l * 0.32) } else { 0.0 });
    let room = l - c[0] - c[1];
    let n = round_even((room - pier) / (wide + pier)).max(0.0) as usize;
    let w = if n > 0 { ((room - pier * (n + 1) as f64) / n as f64).min(wide * 1.2) } else { 0.0 };
    let n = if w < 1.2 { 0 } else { n };
    let p = (room - w * n as f64) / (n + 1) as f64;
    let mut v: Vec<V2> = (0..n).map(|i| { let a = c[0] + p + i as f64 * (w + p); [a, a + w] }).collect();
    if turns[0] { v.insert(0, [0.0, c[0]]) }
    if turns[1] { v.push([l - c[1], l]) }
    v
}
/// One wall of a front `s` with the windows of some floors, `low` metres longer than usual; at the ends of the street fronts
/// with French windows onto balconies, if there are any.
#[allow(clippy::too_many_arguments)]
fn wall(k: &mut Kit, s: &Side, w: &Side, kind: u8, mat: &str, z: V2, f: std::ops::Range<i32>, low: f64, balconies: bool) {
    let c = match kind {
        0 if s.street() => cols(w.l, [true, true], 2.6, 0.7),
        // (at the back, only where a street front begins)
        0 => cols(w.l, [s.o[1] > 0.9, s.o[0] < -0.9], 2.0, 1.5),
        1 => cols(w.l, [false, false], 2.8, 0.8),
        _ => vec![if w.e[0] > 0.0 { [0.0, w.l - 0.12] } else { [0.12, w.l] }],
    };
    // (from afar the short walls are too narrow for their windows)
    if kind == 2 && k.m.l == 2 { k.quad(w, mat, w.span(0.0), z, 0.0); return }
    // a post in every corner that a window turns
    let at = at(s, w);
    for (i, turns) in [c[0][0] < 0.01, c[c.len() - 1][1] > w.l - 0.01].into_iter().enumerate() {
        if !turns || kind == 2 { continue }
        let t = k.m.pick(0.23, 0.23, 0.42);
        let e = k.m.pick(0.012, 0.012, 0.0);
        let u = if i == 0 { [e, t] } else { [w.l - t, w.l - e] };
        if k.m.l == 2 { k.quad(w, "Cap", u, z, -0.02) } else if s.main() || s.street() && at + i as f64 > 0.01 { k.bx(w, "Cap", u, [-t, -0.012], z, "tb") }
    }
    // (from afar the sills are too thin to tell from the wall)
    let win = Win { panes: if kind == 2 { Panes::One } else { WIDE.panes }, sill: if k.m.l == 2 { "" } else { WIDE.sill }, ..WIDE };
    let rows = k.rows(f.start, f.end, SILL - low, HEAD);
    // (nor does one see how low the windows behind the balconies reach: one wall for all)
    if k.m.l == 2 { k.grid(w, &Grid { mat, u: w.span(0.0), z, cols: &c, rows: &rows, win: &win, ..GRID }) }
    // where the balconies begin and end: they take the corner window and the one beside it
    let on = [balconies && kind == 0 && s.street() && at < 0.01, balconies && kind == 0 && s.street() && at + w.l > s.l - 0.01];
    let (q, take) = (c.len(), if c.len() > 3 || c.len() == 3 && !(on[0] && on[1]) { 2 } else { 1 });
    let mid = |i: usize| (c[i - 1][1] + c[i][0]) / 2.0;
    let x = [if on[0] { mid(take) } else { 0.0 }, if on[1] { mid(q - take) } else { w.l }];
    for (i, u) in [[0.0, x[0]], x, [x[1], w.l]].into_iter().enumerate() {
        if u[1] - u[0] < 0.01 { continue }
        let c: Vec<V2> = c.iter().copied().filter(|c| c[0] >= u[0] && c[1] <= u[1]).collect();
        let mut rows = rows.clone();
        if i != 1 { for r in rows.iter_mut().skip(1) { r[0] -= SILL - 0.12 } }
        let u = [if u[0] < 0.01 { w.u0(0.0) } else { u[0] }, if u[1] > w.l - 0.01 { w.u1(0.0) } else { u[1] }];
        if k.m.l < 2 { k.grid(w, &Grid { mat, u, z, cols: &c, rows: &rows, win: &win, ..GRID }) }
        if i != 1 { for f in f.start + 1..f.end { let z = k.z(f); balcony(k, w, u, z, [i == 2 || !s.o[0].gt(&0.9), i == 0 || !s.main()]) } continue }
        // the grille of the cooler under each window
        if k.m.near() && kind < 2 && mat == "Wall" { for c in &c { if c[1] - c[0] > 1.5 { let u = (c[0] + c[1]) / 2.0; for r in &rows { k.quad(w, "Grille", [u - 0.34, u + 0.34], [r[0] - 0.58, r[0] - 0.22], 0.012) } } } }
    }
}
/// A balcony: a white slab and panels of clouded glass. An end that is not `shut` meets the one round the corner.
fn balcony(k: &mut Kit, s: &Side, u: V2, z: f64, shut: [bool; 2]) {
    let far = [if shut[0] { u[0] } else { u[0] - OUT }, if shut[1] { u[1] } else { u[1] + OUT }];
    // (the piece at the corner belongs to the main front's)
    k.bx(s, "Edge", [u[0], far[1]], [0.0, OUT], [z - 0.18, z], if k.m.l < 2 { "k" } else if shut[0] { "kb" } else { "kbl" });
    let t = 0.06;
    let z = [z + 0.08, z + 0.98];
    // (from afar the panels along the front are one sheet with two sides)
    if k.m.l == 2 { for [a, b] in [far, [far[1], far[0]]] { let q = |u: f64, z: f64| s.at(u, OUT - t, z); k.m.quad("Screen", q(a, z[0]), q(b, z[0]), q(b, z[1]), q(a, z[1])) } return }
    k.bx(s, "Screen", [far[0] + if shut[0] { 0.0 } else { t }, far[1] - if shut[1] { 0.0 } else { t }], [OUT - 2.0 * t, OUT - t], z, "b");
    for i in 0..2 { if shut[i] { let a = if i == 0 { u[0] } else { u[1] - t }; k.bx(s, "Screen", [a, a + t], [0.0, OUT - 2.0 * t], z, "kf") } }
}
/// A rail of three pipes on posts along `p`, `h` high.
fn pipes(k: &mut Kit, p: &[V3], h: f64) {
    for q in p.windows(2) {
        // (what the pipes cover, as one bar)
        if k.m.l == 1 { let (a, b, t) = (add(q[0], [0.0, 0.0, h * 0.7]), add(q[1], [0.0, 0.0, h * 0.7]), [0.0, 0.0, 0.16]); k.m.quad("Rail", a, b, add(b, t), add(a, t)); k.m.quad("Rail", b, a, add(a, t), add(b, t)) }
        if !k.m.near() { continue }
        for i in 1..=3 { let z = [0.0, 0.0, h * i as f64 / 3.0]; k.beam(add(q[0], z), add(q[1], z), 0.05, "Rail") }
        let d = sub(q[1], q[0]);
        let n = (dot(d, d).sqrt() / 1.9).ceil().max(1.0) as usize;
        for i in 0..n { let a = lerp(q[0], q[1], i as f64 / n as f64); k.beam(a, add(a, [0.0, 0.0, h]), 0.05, "Rail") }
    }
}
/// The street level: granite with a glazed lobby in the middle and hedges under the windows; shops; two floors of granite
/// with show windows. Returns its top and the first floor over it.
fn street(k: &mut Kit, ss: &[Side], ground: u8) -> (f64, i32) {
    let w = 0.12;
    let low = Win { deep: 0.25, frame: "Steel", sill: "", ..WIDE };
    let shop = Shop { frame: "Steel", foot: "Granite", awning: if ground == 2 { "Awning" } else { "" }, ..SHOP };
    let door = Entry { wide: 3.0, head: 1.0, frame: "Steel", ..ENTRY };
    let base = Street { wall: "Granite", shop: &shop, entry: door, win: &low, end: 0.7, pier: 0.7, bay: 0.0, head: 0.95, win_wide: 2.8, back: 4.2, sill: 0.75, ..STREET };
    let two = ground == 3 && k.n >= 7;
    for s in ss {
        if ground > 1 || !s.main() { k.street(&[*s], &Street { bay: if ground == 1 { 0.0 } else { BAY }, head: if ground == 1 { 0.95 } else { 0.55 }, ..base }, GH, w) } else { lobby(k, s, &base, w) }
        if ground == 1 && s.street() { hedges(k, s, &base, w) }
    }
    // the flat canopy: over the whole lobby, or over the door between two shops
    if let Some(s) = ss.iter().find(|s| s.main()) {
        let l = s.l - 2.0 * base.end + base.pier;
        let bays = round_even(l / BAY).max(1.0);
        let (c, half) = if ground == 1 { (s.l / 2.0, HALF.min(s.l * 0.36) + 0.7) } else { (base.end + l / bays * ((bays / 2.0).floor() + 0.5) - base.pier / 2.0, 2.5) };
        if bays > 1.0 || ground == 1 { k.marquee(s, [c - half, c + half], w, 3.42, 1.5, 0.24, "Steel") }
    }
    if !two { return (belt(k, ss, GH), 1) }
    k.course(ss, "Steel", GH, 0.22, 0.18);
    for s in ss {
        let c = if s.street() { spread(s.l, 0.35, BAY, 4.0) } else { spread(s.l, 1.2, 6.3, 2.8) };
        let rows = k.rows(1, 2, 0.55, 2.75);
        k.grid(s, &Grid { mat: "Granite", u: s.span(w), z: [GH, k.z(2)], w, cols: &c, rows: &rows, win: &Win { panes: Panes::Leaves(3), ..low }, ..GRID });
    }
    let top = k.z(2);
    (belt(k, ss, top), 2)
}
/// The pale stone belt that closes the granite and carries the brick.
fn belt(k: &mut Kit, ss: &[Side], z: f64) -> f64 { k.steps(ss, "Edge", z, 0.0, &[[0.52, 0.24], [0.14, 0.40]]) }
/// from one shop to the next; half the lobby's glass
const BAY: f64 = 5.4;
const HALF: f64 = 4.6;
fn lobby(k: &mut Kit, s: &Side, g: &Street, w: f64) {
    let (c, half) = (s.l / 2.0, HALF.min(s.l * 0.36));
    let e = g.entry.wide.min(half * 0.9) / 2.0;
    let head = GH - 1.0;
    let glass = [hole([c - half, c - e - 0.25], 0.0, head), hole([c - e, c + e], 0.0, head), hole([c + e + 0.25, c + half], 0.0, head)];
    let rest: Vec<Hole> = beside(s).iter().map(|u| hole(*u, g.sill, GH - g.head)).collect();
    let all: Vec<Hole> = glass.iter().chain(&rest).copied().collect();
    k.panel(s, g.wall, s.span(w), [0.0, GH], w, &all);
    let pane = Shop { board: "", foot: "Granite", ..*g.shop };
    for h in [glass[0], glass[2]] { k.shop(s, &h, w, g.wall, &pane, None) }
    k.entrance(s, &glass[1], w, g.wall, &g.entry);
    for h in &rest { k.win(s, h, w, g.wall, g.win) }
}
/// the windows left and right of the lobby
fn beside(s: &Side) -> Vec<V2> {
    let (c, half) = (s.l / 2.0, HALF.min(s.l * 0.36));
    if c - half < 3.6 { return vec![] }
    let one = spread(c - half, 0.5, 4.2, 2.8);
    one.iter().copied().chain(one.iter().map(|u| [u[0] + c + half, u[1] + c + half])).collect()
}
/// low hedges in granite troughs under the windows of the street level
fn hedges(k: &mut Kit, s: &Side, g: &Street, w: f64) {
    let u = if s.main() { beside(s) } else { spread(s.l, g.end, g.back, g.win_wide) };
    for c in u { k.bx(s, "Granite", [c[0] - 0.3, c[1] + 0.3], [w, w + 0.62], [0.0, 0.5], "k"); k.bx(s, "Hedge", [c[0] - 0.22, c[1] + 0.22], [w + 0.08, w + 0.54], [0.5, 0.92], "kb") }
}
