//! DAYLIGHT FACTORY, after the factories on the Brooklyn waterfront, 1911: a frame of bare concrete with brick panels, and steel
//! windows of many small panes as wide as its bays. Shapes: the block with higher corners; a long lantern of glass on its roof;
//! a stair tower of the same concrete at the street corner that carries the wooden tank.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot, Tray};

const GH: f64 = 5.0;
const FL: f64 = 4.2;
/// a window from the floor: its sill and its head; and how high the beam at each floor is, most of it under the floor
const SILL: f64 = 1.05;
const HEAD: f64 = 3.75;
const BEAM: V2 = [0.45, 0.25];
/// from pier to pier; how wide one is, and one at a corner
const BAY: f64 = 5.8;
const PIER: f64 = 0.80;
const END: f64 = 1.15;
/// how far the beams and the piers stand in front of the brick
const FLAT: f64 = 0.12;
const OUT: f64 = 0.30;
/// the parapet, and how far the stair tower stands in front of the walls
const EDGE: f64 = 1.10;
const STEP: f64 = 0.62;

const STEEL: Win = Win { panes: Panes::Steel(12, 5), deep: 0.34, sill: "Beam", bar: 0.09, frame: "Frame", ..WIN };

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (hw, hd, n) = (lot.w / 2.0 - 0.45, lot.d / 2.0 - 0.45, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let ring = block([-hw, -hd, hw, hd], 0.0);
    let ss = sides(&ring);
    let roof = k.z(n);
    let stair = if lot.shape == 3 { (slim * 0.25).clamp(2.6, 5.6) } else { 0.0 };

    // the last floor or two are its crown: over a stronger beam, their windows by twos
    let crown = n - match n { 0..=4 => 0, 5..=8 => 1, _ => 2 };
    let zc = k.z(crown);
    for s in &ss {
        let f = front(s, stair);
        ground(&mut k, s, &f, lot.ground, roof);
        if n > 1 { floors(&mut k, s, &f, [GH, zc], 1..crown, false) }
        if crown < n { floors(&mut k, s, &f, [zc, roof], crown..n, true) }
        for (i, u) in f.piers.iter().enumerate() {
            let end = i == 0 || i == f.piers.len() - 1;
            // (at the back those between the corners stop under the slab of the cornice)
            post(&mut k, s, "Concrete", *u, [0.0, OUT], [0.0, if s.street() || end { roof + EDGE } else { roof }]);
            if !s.street() { if end { cap(&mut k, s, *u, roof + EDGE - 0.05) } continue }
            plinth(&mut k, s, *u, OUT);
            // each ends over the coping in a block, with a tile set in it
            if !(end && lot.shape == 1) { cap(&mut k, s, *u, roof + EDGE - 0.05) }
            if k.m.near() { tile(&mut k, s, [(u[0] + u[1]) / 2.0, roof + 0.66], 0.24, OUT + 0.012) }
        }
    }
    // (the courses stop at the stair tower)
    let ss: Vec<Side> = ss.iter().map(|s| if stair <= 0.0 || !s.street() { *s } else if s.main() { s.part(0.0, s.l - stair) } else { s.part(stair, s.l) }).collect();
    // a beam at every floor, a stronger one over the street and under the crown
    for f in 1..n {
        let z = k.z(f) - BEAM[0];
        if f == 1 || f == crown { band(&mut k, &ss, "Concrete", z, &[[BEAM[0], FLAT], [0.20, 0.42], [0.10, 0.36]]); } else { band(&mut k, &ss, "Concrete", z, &[[BEAM[0] + BEAM[1], FLAT]]); }
    }
    cornice(&mut k, &ss, roof);
    k.roof(&ring, roof, EDGE, "Wall", "Cap", "Roof", lot.shape > 1);
    k.area(&ring, n);
    match lot.shape {
        1 => for s in &sides(&ring) { if s.street() { let f = front(s, 0.0); horns(&mut k, s, &f, roof) } },
        2 => { lantern(&mut k, hw, hd, roof); k.info.eaves = roof }
        _ => {
            tower(&mut k, [hw, hd], stair, roof);
            // (the larger piece of roof beside the tower)
            let (i, t) = (0.5, stair + 0.5);
            let (a, b) = (Tray { x0: -hw + i, y0: -hd + i, x1: hw - t, y1: hd - i, z: roof + 0.02 }, Tray { x0: -hw + i, y0: -hd + t, x1: hw - i, y1: hd - i, z: roof + 0.02 });
            let best = if a.area() > b.area() { a } else { b };
            if best.x1 - best.x0 > 2.0 && best.y1 - best.y0 > 2.0 { k.info.trays.push(best) } else { k.info.eaves = roof }
        }
    }
    k.info
}

// ------------------------------------------------------------------------------------------------------------ the frame
/// The frame on one front: from where to where it goes, its bays, which of them are solid (two smaller windows in concrete, the
/// brick only under them, as everywhere), and its piers.
struct Front { bays: Vec<V2>, solid: Vec<bool>, piers: Vec<V2> }
fn front(s: &Side, stair: f64) -> Front {
    let (left, right) = (stair > 0.0 && s.o[0] > 0.9, stair > 0.0 && s.main());
    let (a, b) = (if left { stair } else { 0.0 }, if right { s.l - stair } else { s.l });
    let (e0, e1) = (if left { PIER } else { END }, if right { PIER } else { END });
    let long = b - a - e0 - e1 + PIER;
    let t = long / BAY;
    // (a long main front has its entrance in the middle)
    let n = if s.main() && t > 5.6 { 2.0 * ((t - 1.0) / 2.0).round() + 1.0 } else { round_even(t).max(1.0) };
    let bays: Vec<V2> = (0..n as usize).map(|i| { let u = a + e0 + long / n * i as f64; [u, u + long / n - PIER] }).collect();
    let n = bays.len();
    let solid = (0..n).map(|i| s.street() && (n >= 6 && (i == 0 && !left || i == n - 1 && !right) || n >= 9 && s.main() && i == n / 2)).collect();
    let mut piers = vec![[a, a + e0]];
    piers.extend(bays.windows(2).map(|c| [c[0][1], c[1][0]]));
    piers.push([b - e1, b]);
    Front { bays, solid, piers }
}
/// From end to end of a layer `w` out: round the corner where it reaches one.
fn reach(s: &Side, u: V2, w: f64) -> V2 { [if u[0] < 0.01 { s.u0(w) } else { u[0] }, if u[1] > s.l - 0.01 { s.u1(w) } else { u[1] }] }
/// A strip of wall in front of another, with its two sides where it does not end at a corner of the building.
fn post(k: &mut Kit, s: &Side, mat: &str, u: V2, w: V2, z: V2) {
    k.quad(s, mat, reach(s, u, w[1]), z, w[1]);
    if !k.m.mid() { return }
    // (a little into the wall: no light between the two)
    let (q, w) = (|u: f64, w: f64, z: f64| s.at(u, w, z), [w[0] - 0.03, w[1]]);
    if u[0] > 0.01 { k.m.quad(mat, q(u[0], w[0], z[0]), q(u[0], w[1], z[0]), q(u[0], w[1], z[1]), q(u[0], w[0], z[1])) }
    if u[1] < s.l - 0.01 { k.m.quad(mat, q(u[1], w[1], z[0]), q(u[1], w[0], z[0]), q(u[1], w[0], z[1]), q(u[1], w[1], z[1])) }
}
/// The foot of a pier whose face is `w` out: a little wider, or their sides would lie in one plane.
fn plinth(k: &mut Kit, s: &Side, u: V2, w: f64) {
    let v = [if u[0] > 0.01 { u[0] - 0.03 } else { u[0] }, if u[1] < s.l - 0.01 { u[1] + 0.03 } else { u[1] }];
    post(k, s, "Foot", v, [w, w + 0.06], [0.0, 0.8]);
    if k.m.mid() { k.strip(s, "Foot", Some(reach(s, v, w)), w - 0.03, w + 0.06, 0.8, true) }
}
/// A course round the building, closed above and below back to the wall.
fn band(k: &mut Kit, ss: &[Side], mat: &str, z: f64, prof: &[V2]) -> f64 {
    let t = k.steps(ss, mat, z, 0.0, prof);
    if k.m.mid() { for s in ss { k.strip(s, mat, None, -0.05, 0.02, z, false) } }
    t
}
/// The block on top of a pier.
fn cap(k: &mut Kit, s: &Side, u: V2, z: f64) {
    let (u, w) = (reach(s, u, OUT), [-0.44, OUT + 0.08]);
    k.bx(s, "Cap", [u[0] - 0.08, u[1] + 0.08], w, [z, z + 0.42], "b");
}
/// A square tile set on its corner.
fn tile(k: &mut Kit, s: &Side, c: V2, r: f64, w: f64) {
    let q = [[0.0, -r], [r, 0.0], [0.0, r], [-r, 0.0]].map(|p| s.at(c[0] + p[0], w, c[1] + p[1]));
    k.m.poly("Tile", &q)
}

// ------------------------------------------------------------------------------------------------------------ the floors
/// Steel windows from pier to pier over brick; in the solid bays two smaller ones in concrete, and two in every bay of the crown.
fn floors(k: &mut Kit, s: &Side, f: &Front, z: V2, r: std::ops::Range<i32>, crown: bool) {
    let rows = k.rows(r.start, r.end, SILL, HEAD);
    let back = Win { panes: Panes::Steel(8, 4), sill: "", ..STEEL };
    let steel = if k.lean > 1 { Win { sill: "", ..STEEL } } else { STEEL };
    let (mut i, n) = (0, f.bays.len());
    // (from afar the ledges are what is left of the windows' depth: they catch the light)
    if !k.m.mid() { for r in &rows { k.strip(s, "Beam", Some([f.bays[0][0], f.bays[n - 1][1]]), -STEEL.deep, 0.05, r[0], true) } }
    while i < n {
        if f.solid[i] {
            let two = Win { panes: Panes::Steel(4, 5), ..steel };
            let u = f.bays[i];
            let rows = k.rows(r.start, r.end, SILL, HEAD - 0.25);
            k.grid(s, &Grid { mat: "Concrete", u, z, w: 0.17, cols: &split(&[[u[0] + 0.62, u[1] - 0.62]], 2, 0.62), rows: &rows, win: &two, ..GRID });
            // (the brick under each window is as high as under the wide ones)
            for r in &rows {
                let z = [r[0] - SILL + BEAM[1], r[0] - 0.13];
                if k.m.l == 2 { k.quad(s, "Wall", [u[0] + 0.62, u[1] - 0.62], z, 0.21) } else { for c in split(&[[u[0] + 0.62, u[1] - 0.62]], 2, 0.62) { k.quad(s, "Wall", c, z, 0.17 + k.m.pick(0.012, 0.03, 0.03)) } }
            }
            i += 1;
            continue;
        }
        let j = (i..n).find(|j| f.solid[*j]).unwrap_or(n);
        if crown && s.street() {
            let two = Win { panes: Panes::Steel(6, 5), ..steel };
            k.grid(s, &Grid { u: [f.piers[i][0], f.piers[j][1]], z, cols: &split(&f.bays[i..j], 2, 0.44), rows: &rows, win: &two, ..GRID });
            // (a slim post of concrete between the two, from beam to beam)
            for c in &f.bays[i..j] { let m = (c[0] + c[1]) / 2.0; post(k, s, "Concrete", [m - 0.22, m + 0.22], [0.0, 0.20], z) }
            i = j;
            continue;
        }
        k.grid(s, &Grid { u: [f.piers[i][0], f.piers[j][1]], z, cols: &f.bays[i..j], rows: &rows, win: if s.street() { &steel } else { &back }, ..GRID });
        i = j;
    }
}
/// The beam at the roof: a slab on blocks, and the brick parapet stands on it.
fn cornice(k: &mut Kit, ss: &[Side], z: f64) {
    let t = band(k, ss, "Concrete", z - BEAM[0] - 0.12, &[[0.50, FLAT]]);
    k.steps(ss, "Cap", t, 0.0, &[[0.16, 0.50], [0.12, 0.58]]);
    for s in ss { k.strip(s, "Cap", None, -0.05, 0.02, t + 0.28, true) }
    if k.m.mid() { for s in ss { if s.street() {
        let n = (s.l / if k.lean > 1 { 1.45 } else { 0.97 }).round().max(1.0);
        let at: Vec<f64> = (0..n as usize).map(|i| (i as f64 + 0.5) * s.l / n).collect();
        k.row(s, "Cap", &at, FLAT - 0.02, t - 0.30, [0.30, 0.30, 0.34]);
    } } }
}
/// The higher parapet over the bay at each corner, with a step in its middle.
fn horns(k: &mut Kit, s: &Side, f: &Front, z: f64) {
    let n = f.bays.len();
    let wide = if n >= 3 { f.piers[1][1] } else { (s.l * 0.32).min(END + 1.6) };
    let mut at = vec![[0.0, wide], [s.l - wide, s.l]];
    if n >= 9 && s.main() { at.push([f.piers[n / 2][0], f.piers[n / 2 + 1][1]]) }
    for u in at {
        let (w, z0, z1) = ([-0.44, OUT], z + 0.2, z + EDGE + 0.85);
        let o = reach(s, u, w[1]);
        k.bx(s, "Concrete", o, w, [z0, z1], "b");
        k.bx(s, "Cap", [o[0] - 0.09, o[1] + 0.09], [w[0] - 0.08, w[1] + 0.09], [z1, z1 + 0.18], "");
        let (c, h) = ((u[0] + u[1]) / 2.0, (u[1] - u[0]) * 0.24);
        k.bx(s, "Concrete", [c - h, c + h], w, [z1 + 0.10, z1 + 0.62], "b");
        k.bx(s, "Cap", [c - h - 0.09, c + h + 0.09], [w[0] - 0.08, w[1] + 0.09], [z1 + 0.62, z1 + 0.80], "");
        // (brick between its piers, and a large tile)
        k.quad(s, "Wall", [u[0] + END * 0.75, u[1] - PIER], [z0 + 0.45, z1 - 0.25], w[1] + 0.012);
        if k.m.mid() { tile(k, s, [c, (z0 + z1) / 2.0 + 0.32], 0.66, w[1] + 0.03) }
    }
}

// ------------------------------------------------------------------------------------------------------------ the street
/// The street level: loading docks (1), shops in the bays (2), or steel windows and the office door (3).
fn ground(k: &mut Kit, s: &Side, f: &Front, kind: u8, roof: f64) {
    let (n, high) = (f.bays.len(), GH - BEAM[0]);
    let (a, b) = (f.bays[0][0], f.bays[n - 1][1]);
    if !s.street() {
        let back = Win { panes: Panes::Steel(8, 4), sill: "", ..STEEL };
        k.grid(s, &Grid { u: [f.piers[0][0], f.piers[n][1]], z: [0.0, GH], cols: &f.bays, rows: &[[1.5, high - 0.1]], win: &back, ..GRID });
        return;
    }
    let i = Side { a: s.p(a, 0.0), l: b - a, e: [0.0; 2], ..*s };
    // (behind the piers at its ends)
    for u in [f.piers[0], f.piers[n]] { k.quad(s, "Wall", u, [0.0, GH], 0.0) }
    let entry = Entry { wide: 2.8, head: 1.15, frame: "Steel", stone: "Concrete", cover: Cover::None, lamps: true, ..ENTRY };
    if kind == 1 { docks(k, &i, f, a, &entry, roof); return }
    let shop = Shop { frame: "Steel", foot: "Foot", ..SHOP };
    let low = Win { panes: Panes::Steel(12, 6), ..STEEL };
    let street = Street { wall: "Wall", head: GH - high, end: 0.0, bay: (i.l + PIER) / n as f64, pier: PIER, shop: &shop, entry, win: &low, sill: 1.15, ..STREET };
    let street = if kind == 3 { Street { bay: 0.0, end: -PIER / 2.0, back: street.bay, win_wide: f.bays[0][1] - f.bays[0][0], ..street } } else { street };
    k.street(&[i], &street, GH, 0.0);
    if s.main() { let u = f.bays[n / 2]; k.marquee(s, [u[0] + 0.05, u[1] - 0.05], 0.0, high - 0.35, 1.5, 0.28, "Steel") }
}
/// A platform with a roll-up door in every bay, and one roof of steel over all of them.
fn docks(k: &mut Kit, s: &Side, f: &Front, a: f64, entry: &Entry, roof: f64) {
    let (high, n) = (GH - BEAM[0], f.bays.len());
    let bays: Vec<V2> = f.bays.iter().map(|u| [u[0] - a, u[1] - a]).collect();
    let way = if s.main() { Some(n / 2) } else { None };
    let holes: Vec<Hole> = bays.iter().enumerate().map(|(i, u)| {
        let c = (u[0] + u[1]) / 2.0;
        if way == Some(i) { let h = entry.wide.min(u[1] - u[0] - 0.4) / 2.0; hole([c - h, c + h], 0.0, GH - entry.head) } else { let h = (u[1] - u[0] - 0.7).min(4.0) / 2.0; hole([c - h, c + h], 1.10, high - 0.35) }
    }).collect();
    k.panel(s, "Wall", s.span(0.0), [0.0, GH], 0.0, &holes);
    for (i, h) in holes.iter().enumerate() {
        if way == Some(i) { k.entrance(s, h, 0.0, "Wall", entry); continue }
        shutter(k, s, h);
        // the platform, its iron edge and what the lorries touch
        let u = bays[i];
        k.bx(s, "Foot", u, [0.0, 0.95], [0.0, 1.10], "kb");
        if !k.m.near() { continue }
        k.quad(s, "Steel", u, [0.96, 1.08], 0.96);
        for x in [h.u[0] + 0.45, h.u[1] - 0.45] { k.bx(s, "Iron", [x - 0.14, x + 0.14], [0.95, 1.10], [0.45, 0.92], "kb") }
    }
    let z = high - 0.22;
    let u = [bays[0][0], bays[n - 1][1]];
    k.bx(s, "Steel", u, [0.0, 1.75], [z, z + 0.26], "k");
    if !k.m.near() { return }
    k.strip(s, "Glow", Some([u[0] + 0.4, u[1] - 0.4]), 0.75, 0.95, z - 0.006, false);
    let up = (z + 2.1).min(roof + 0.6);
    for p in &f.piers { let c = cl((p[0] + p[1]) / 2.0 - a, u[0] + 0.1, u[1] - 0.1); k.beam(s.at(c, 1.55, z + 0.24), s.at(c, OUT - 0.02, up), 0.06, "Steel") }
}
/// A door that rolls up, of steel slats.
fn shutter(k: &mut Kit, s: &Side, h: &Hole) {
    let ([a, b], [z0, z1], back) = (h.u, h.z, -0.30);
    if k.m.mid() {
        let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
        k.m.quad("Concrete", q(a, 0.0, z0), q(a, back, z0), q(a, back, z1), q(a, 0.0, z1));
        k.m.quad("Concrete", q(b, back, z0), q(b, 0.0, z0), q(b, 0.0, z1), q(b, back, z1));
        k.m.quad("Concrete", q(a, back, z1), q(b, back, z1), q(b, 0.0, z1), q(a, 0.0, z1));
        k.m.quad("Foot", q(a, 0.0, z0), q(b, 0.0, z0), q(b, back, z0), q(a, back, z0));
    }
    let past = if k.m.mid() { 0.0 } else { 0.3 };
    k.quad(s, "Shutter", [a - past, b + past], [z0 - past, z1 + past], back);
    if !k.m.near() { return }
    let n = 11;
    for i in 1..n { let y = z0 + (z1 - z0) * i as f64 / n as f64; k.quad(s, "Steel", [a, b], [y - 0.02, y + 0.02], back + 0.012) }
    for u in [[a, a + 0.10], [b - 0.10, b]] { k.bx(s, "Steel", u, [back, back + 0.10], [z0, z1], "kbt") }
    k.bx(s, "Steel", [a, b], [back, back + 0.24], [z1 - 0.36, z1], "kt");
}

// ------------------------------------------------------------------------------------------------------------ on the roof
/// A long lantern: steel windows on both sides under a low roof with lights in it, and a gable of brick at each end.
fn lantern(k: &mut Kit, hw: f64, hd: f64, z: f64) {
    let wide = hw >= hd;
    let (a, b) = if wide { (hw, hd) } else { (hd, hw) };
    let (a, b) = (a - (a * 0.16).clamp(1.3, 4.2), (b * 0.44).clamp(1.3, 5.2));
    let r = if wide { block([-a, -b, a, b], 0.0) } else { block([-b, -a, b, a], 0.0) };
    let (z1, rise) = (z + 2.9, b * 0.36);
    for s in &sides(&r) {
        let end = (s.o[0].abs() > 0.5) == wide;
        let win = Win { panes: if end { Panes::Steel(6, 4) } else { Panes::Steel(6, 3) }, sill: "Cap", ..STEEL };
        let cols = if end { spread(s.l, 0.7, 3.4, 2.4) } else { spread(s.l, 0.35, 2.9, 2.5) };
        k.grid(s, &Grid { mat: if end { "Wall" } else { "Concrete" }, u: s.span(0.0), z: [z, z1], cols: &cols, rows: &[[z + 0.95, z1 - 0.35]], win: &win, ..GRID });
        if end { let q = [s.at(0.0, 0.0, z1), s.at(s.l, 0.0, z1), s.at(s.l / 2.0, 0.0, z1 + rise)]; k.m.poly("Wall", &q) }
    }
    // (along the ridge, across it, up)
    let at = |x: f64, y: f64, z: f64| if wide { [x, y, z] } else { [-y, x, z] };
    let (oa, ob, t) = (a + 0.30, b + 0.45, 0.20);
    let (low, top) = (z1 - rise * 0.45 / b, z1 + rise);
    for m in [1.0, -1.0] {
        let q = |x: f64, y: f64, z: f64| at(x * m, y * m, z);
        k.m.quad("Cap", q(-oa, ob, low + t), q(-oa, 0.0, top + t), q(oa, 0.0, top + t), q(oa, ob, low + t));
        k.m.quad("Cap", q(oa, ob, low), q(-oa, ob, low), q(-oa, ob, low + t), q(oa, ob, low + t));
        if k.m.mid() {
            // its underside, and its edge up the gable
            k.m.quad("Cap", q(oa, ob, low), q(oa, 0.0, top), q(-oa, 0.0, top), q(-oa, ob, low));
            k.m.quad("Cap", q(oa, 0.0, top), q(oa, ob, low), q(oa, ob, low + t), q(oa, 0.0, top + t));
            k.m.quad("Cap", q(-oa, ob, low), q(-oa, 0.0, top), q(-oa, 0.0, top + t), q(-oa, ob, low + t));
        }
        // lights in the slope
        let n = (2.0 * a / 2.9).round().max(1.0);
        let up = |y: f64| top + t + 0.05 - (top - low) * y / ob;
        if k.m.mid() { for i in 0..n as usize { let c = -a + (i as f64 + 0.5) * 2.0 * a / n; let x = a / n - 0.28; k.m.quad("Light", q(c - x, b * 0.90, up(b * 0.90)), q(c - x, b * 0.24, up(b * 0.24)), q(c + x, b * 0.24, up(b * 0.24)), q(c + x, b * 0.90, up(b * 0.90))) } }
        else { k.m.quad("Light", q(-a * 0.96, b * 0.86, up(b * 0.86)), q(-a * 0.96, b * 0.30, up(b * 0.30)), q(a * 0.96, b * 0.30, up(b * 0.30)), q(a * 0.96, b * 0.86, up(b * 0.86))) }
    }
}
/// The stair tower: the concrete of the frame with brick under its windows, which are half a floor off the others, and the tank on
/// its roof.
fn tower(k: &mut Kit, h: V2, t: f64, roof: f64) {
    let r = block([h[0] - t, -h[1] - STEP, h[0] + STEP, -h[1] + t], 0.0);
    let ss = sides(&r);
    let top = roof + 1.45;
    for s in &ss {
        if !s.street() {
            // over the roof, and the strip that stands in front of the walls
            k.quad(s, "Concrete", s.span(0.0), [roof - 0.2, top], 0.0);
            k.quad(s, "Concrete", if s.o[1] > 0.5 { [0.0, STEP + 0.05] } else { [s.l - STEP - 0.05, s.l] }, [0.0, roof], 0.0);
            continue;
        }
        let (c, x) = (s.l / 2.0, (s.l * 0.24).clamp(0.6, 1.25));
        let u = [c - x, c + x];
        let mut holes: Vec<Hole> = (1..k.n).map(|f| hole(u, k.z(f) - 0.85, k.z(f) + 2.05)).collect();
        let door = hole(u, 0.0, 3.35);
        holes.push(if s.main() { door } else { hole(u, 1.20, 3.35) });
        // one tall strip of windows with a flat frame round them, and under each a panel of brick as under the others
        k.panel(s, "Concrete", s.span(0.0), [0.0, top], 0.0, &holes);
        for f in 2..k.n { k.quad(s, "Wall", u, [k.z(f) - 1.85, k.z(f) - 0.98], k.m.pick(0.012, 0.03, 0.04)) }
        let (low, high) = (if s.main() { 3.35 } else { 1.20 }, if k.n > 1 { roof - FL + 2.05 } else { 3.35 });
        if high > low {
            for x in [[u[0] - 0.30, u[0]], [u[1], u[1] + 0.30]] { k.quad(s, "Concrete", x, [low, high], 0.02) }
            k.bx(s, "Concrete", [u[0] - 0.42, u[1] + 0.42], [0.0, 0.16], [high, high + 0.42], "k");
            if k.m.near() { for f in 1..k.n - 1 { tile(k, s, [c, k.z(f) + 2.785], 0.30, 0.024) } }
        }
        let win = Win { panes: Panes::Steel(6, 6), ..STEEL };
        for w in holes.iter().take(k.n as usize - s.main() as usize) { k.win(s, w, 0.0, "Concrete", &win) }
        if s.main() { k.entrance(s, &door, 0.0, "Concrete", &Entry { frame: "Steel", stone: if s.l > 3.8 { "Concrete" } else { "" }, lamps: false, ..ENTRY }) }
        // flat piers at its corners
        let e = (s.l * 0.15).clamp(0.4, 0.8);
        for u in [[0.0, e], [s.l - e, s.l]] { post(k, s, "Concrete", u, [0.0, 0.14], [0.0, top - 0.25]); plinth(k, s, u, 0.14) }
    }
    let z = band(k, &ss, "Concrete", top - 0.35, &[[0.18, 0.20], [0.22, 0.34], [0.12, 0.42]]);
    if k.m.mid() { for s in &ss { let n = (s.l / 0.8).round().max(1.0); let at: Vec<f64> = (0..n as usize).map(|i| (i as f64 + 0.5) * s.l / n).collect(); k.row(s, "Concrete", &at, 0.0, top - 0.66, [0.30, 0.31, 0.19]) } }
    k.roof(&r, z - 0.05, 0.10, "Concrete", "Cap", "Roof", true);
    barrel(k, [h[0] + (STEP - t) / 2.0, -h[1] + (t - STEP) / 2.0], z, (t * 0.33).clamp(0.95, 1.75));
}
/// A wooden tank with iron hoops, on two beams.
fn barrel(k: &mut Kit, c: V2, z: f64, r: f64) {
    let (h, n) = (2.35, k.m.pick(18, 10, 7));
    for x in [-r * 0.55, r * 0.55] { k.m.bx("Iron", c[0] + x - 0.12, c[1] - r * 0.95, z, c[0] + x + 0.12, c[1] + r * 0.95, z + 0.32, "") }
    let (a, b) = (z + 0.32, z + 0.32 + h);
    k.m.prism("Tank", &ngon(c[0], c[1], r, n, 0.5), a, b, None, Some("Iron"));
    if k.m.near() { for i in 0..5 { let y = a + h * (0.06 + 0.21 * i as f64); k.m.prism("Iron", &ngon(c[0], c[1], r + 0.025, n, 0.5), y, y + 0.06, None, None) } }
    let (rim, tip) = (ngon(c[0], c[1], r + 0.14, n, 0.5), [c[0], c[1], b + 0.72]);
    for i in 0..n { let (p, q) = (rim[i], rim[(i + 1) % n]); k.m.poly("TankTop", &[at(p, b - 0.04), at(q, b - 0.04), tip]) }
}
