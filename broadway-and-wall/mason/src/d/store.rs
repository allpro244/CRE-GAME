//! DEPARTMENT STORE, after the great stores of Fifth Avenue, New York, 1906: two floors of show windows between tall stone columns,
//! wide windows by twos between flat pilasters over them, a strong cornice and an attic floor. Shapes: the full block; a cut street
//! corner with the entrance and a clock over it; a hall with arched windows set back above the cornice.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 5.2;
const FL: f64 = 4.1;
/// a window from the floor: its sill and its head
const SILL: f64 = 0.85;
const HEAD: f64 = 3.30;
/// from column to column; how wide the pier behind a column is, and one at a corner
const BAY: f64 = 5.2;
const PIER: f64 = 1.1;
const END: f64 = 1.35;
/// how far the base stands in front of the upper walls, and the pilasters on these
const OUT: f64 = 0.62;
const FLAT: f64 = 0.20;
/// the floors of the columns, and how high what lies on them is
const BASE: i32 = 2;
const BEAM: f64 = 0.95;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(BASE);
    // (the columns stand inside the lot)
    let (hw, hd, n) = (lot.w / 2.0 - 0.8, lot.d / 2.0 - 0.8, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let up = if lot.shape == 3 { match n { 0..=2 => 0, 3..=5 => 1, _ => 2 } } else { 0 };
    let main = n - up;
    // the great cornice lies under the attic; without one it is the top
    let attic = up == 0 && n > BASE;
    let crown = if attic { main - 1 } else { main };
    let cut = if lot.shape == 2 { (slim * 0.2).clamp(2.2, 4.6) } else { 0.0 };
    let ring = block([-hw, -hd, hw, hd], cut);
    let ss = sides(&ring);
    let (z2, zc, roof) = (k.z(BASE), k.z(crown), k.z(main));

    for s in &ss { if s.cut() { portal(&mut k, s) } else { base(&mut k, s, lot.ground) } }
    let mut z;
    if crown > BASE {
        z = band(&mut k, &ss, "Base", z2 - BEAM, &[[0.36, OUT + 0.10], [0.42, OUT + 0.02], [0.17, OUT + 0.22], [0.20, OUT + 0.52], [0.12, OUT + 0.60]]);
        // (a course over the first floor of a tall one, and under its last)
        let mut f = BASE;
        for g in if crown - BASE >= 6 { vec![BASE + 1, crown - 1, crown] } else { vec![crown] } {
            let y = if g == crown { zc - 0.5 } else { k.z(g) + 0.18 };
            for s in &ss { floors(&mut k, s, [z, y], f..g) }
            z = if g == crown { cornice(&mut k, &ss, y, FLAT) } else { band(&mut k, &ss, "Stone", y - 0.22, &[[0.14, FLAT + 0.08], [0.20, FLAT + 0.30], [0.10, FLAT + 0.36]]) };
            f = g;
        }
    } else { z = cornice(&mut k, &ss, z2 - BEAM, OUT) }
    let over = z;
    if attic {
        for s in &ss { top_floor(&mut k, s, [z, roof], main - 1..main) }
        z = band(&mut k, &ss, "Stone", roof - 0.15, &[[0.18, 0.22], [0.14, 0.40]]);
    }
    let edge = z + 0.95;
    k.roof(&ring, roof, edge - roof, "Wall", "Stone", "Roof", up > 0);
    k.area(&ring, main);
    for s in &ss {
        if s.cut() { clock(&mut k, s, over, edge + 1.1); continue }
        if s.street() { parapet(&mut k, s, [z, edge]) }
        if s.main() && !lot.raised { flags(&mut k, s, z2 + 0.3) }
        // over the middle of a long front it stands up (and where there is no hall over two floors, on every main front)
        let mut mid: Vec<V2> = parts(s).iter().filter(|p| p.strong && p.u[0] > 0.01 && p.u[1] < s.l - 0.01).map(|p| p.u).collect();
        if mid.is_empty() && lot.shape == 3 && s.main() && s.l > 9.0 { mid.push([s.l * 0.22, s.l * 0.78]) }
        // (with two floors it is what tells that shape from the others)
        if n == BASE && lot.shape != 3 { mid.clear() }
        if s.street() && up == 0 { for u in mid { shield(&mut k, s, u, z, edge) } }
    }
    if up > 0 {
        let i = (slim * 0.11).clamp(1.6, 3.0);
        let r = block([-hw + i, -hd + i, hw - i, hd - i], 0.0);
        let ss = sides(&r);
        let z1 = k.z(n);
        for s in &ss { hall(&mut k, s, [roof, z1], main..n) }
        let t = k.steps(&ss, "Stone", z1 - 0.35, 0.0, &[[0.35, 0.22]]);
        let t = k.steps(&ss, "Cap", t, 0.18, &[[0.18, 0.16], [0.22, 0.56], [0.12, 0.66]]);
        k.roof(&r, z1, t - z1 + 0.5, "Wall", "Stone", "Roof", false);
        k.area(&r, up);
    }
    k.info
}

// ------------------------------------------------------------------------------------------------------------ the bays
/// The openings of a front from pier to pier; an odd number on the main one, whose entrance is in the middle.
fn cols(s: &Side) -> Vec<V2> {
    let t = (s.l - 2.0 * END + PIER) / BAY;
    let n = if s.main() && t > 2.4 { 2.0 * ((t - 0.7) / 2.0).round().max(0.0) + 1.0 } else { round_even(t).max(1.0) };
    let b = t * BAY / n;
    (0..n as usize).map(|i| { let u = END + b * i as f64; [u, u + b - PIER] }).collect()
}
/// A piece of a front: from where to where, and its bays. A strong one stands forward in cut stone.
struct Part { u: V2, cols: Vec<V2>, strong: bool }
/// A long street front has strong bays at its ends and in its middle.
fn parts(s: &Side) -> Vec<Part> {
    let c = cols(s);
    let n = c.len();
    let mark = |i: usize| s.street() && n >= 9 && { let m = if n % 2 == 1 { 3 } else { 2 }; i < 1 || i >= n - 1 || (i >= (n - m) / 2 && i < (n + m) / 2) };
    let mut out: Vec<Part> = vec![];
    for (i, u) in c.iter().enumerate() { match out.last_mut() { Some(p) if p.strong == mark(i) => p.cols.push(*u), _ => out.push(Part { u: *u, cols: vec![*u], strong: mark(i) }) } }
    let last = out.len() - 1;
    for (i, p) in out.iter_mut().enumerate() {
        // (the strong one has the piers beside it)
        let more = if p.strong { PIER } else { 0.0 };
        p.u = [if i == 0 { 0.0 } else { p.cols[0][0] - more }, if i == last { s.l } else { p.cols[p.cols.len() - 1][1] + more }];
    }
    out
}
/// the middles of the piers between some bays
fn axes(c: &[V2]) -> Vec<f64> { c.windows(2).map(|c| (c[0][1] + c[1][0]) / 2.0).collect() }
/// From end to end of a layer `w` out: round the corner where it reaches one.
fn reach(s: &Side, u: V2, w: f64) -> V2 { [if u[0] < 0.01 { s.u0(w) } else { u[0] }, if u[1] > s.l - 0.01 { s.u1(w) } else { u[1] }] }
/// The two sides of what stands out from `w[0]` to `w[1]`, where it does not end at a corner of the building.
fn cheeks(k: &mut Kit, s: &Side, mat: &str, u: V2, w: V2, z: V2) {
    if !k.m.mid() && w[1] - w[0] < 0.4 { return }
    // (a little into the wall: no light between the two)
    let (q, w) = (|u: f64, w: f64, z: f64| s.at(u, w, z), [w[0] - 0.03, w[1]]);
    if u[0] > 0.01 { k.m.quad(mat, q(u[0], w[0], z[0]), q(u[0], w[1], z[0]), q(u[0], w[1], z[1]), q(u[0], w[0], z[1])) }
    if u[1] < s.l - 0.01 { k.m.quad(mat, q(u[1], w[1], z[0]), q(u[1], w[0], z[0]), q(u[1], w[0], z[1]), q(u[1], w[1], z[1])) }
}
/// A strip of wall in front of another.
fn post(k: &mut Kit, s: &Side, mat: &str, u: V2, w: V2, z: V2) {
    k.quad(s, mat, reach(s, u, w[1]), z, w[1]);
    cheeks(k, s, mat, u, w, z)
}
/// The joints between the courses of a corner pier.
fn joints(k: &mut Kit, s: &Side, u: V2, w: f64, z: V2) {
    if !k.m.near() || k.lean > 1 { return }
    let n = ((z[1] - z[0]) / 0.62).round().max(1.0);
    for i in 1..n as usize { let y = z[0] + (z[1] - z[0]) * i as f64 / n; k.quad(s, "Panel", reach(s, u, w), [y - 0.035, y + 0.035], w + 0.006) }
}
/// A course round the building, closed above and below back to the wall.
fn band(k: &mut Kit, ss: &[Side], mat: &str, z: f64, prof: &[V2]) -> f64 {
    let t = k.steps(ss, mat, z, 0.0, prof);
    if k.m.mid() { for s in ss { k.strip(s, mat, None, -0.05, 0.02, z, false) } }
    t
}
/// A round piece on a wall.
fn disc(k: &mut Kit, s: &Side, mat: &str, c: V2, r: f64, w: f64) {
    let q: Vec<V3> = ngon(c[0], c[1], r, k.m.pick(20, 12, 8), 0.5).iter().map(|p| s.at(p[0], w, p[1])).collect();
    k.m.poly(mat, &q)
}

// ------------------------------------------------------------------------------------------------------------ the base
/// Two floors of bronze and glass between columns: show windows with awnings (1), shops with doors and boards (2), or shops
/// that stand back behind the columns (3).
fn base(k: &mut Kit, s: &Side, kind: u8) {
    let (c, z2) = (cols(s), GH + FL);
    let (l, high) = (s.l, z2 - BEAM);
    for u in [[0.0, END], [l - END, l]] { corner_pier(k, s, u, high) }
    if !s.street() {
        let low = Win { panes: Panes::Tee(3), sill: "Stone", ..WIN };
        k.grid(s, &Grid { mat: "Base", u: s.span(0.0), z: [0.0, z2], cols: &c, rows: &[[1.3, GH - 0.9], [GH + SILL, GH + HEAD - 0.2]], win: &low, ..GRID });
        return;
    }
    let deep = if kind == 3 { 1.15 } else { 0.0 };
    // (what fills it, between the corner piers)
    let i = Side { a: s.p(END, -deep), l: l - 2.0 * END, e: [0.0; 2], ..*s };
    let inner: Vec<V2> = c.iter().map(|c| [c[0] - END, c[1] - END]).collect();
    let shop = Shop { frame: "Front", foot: "Foot", awning: if kind == 2 { "Awning" } else { "" }, ..SHOP };
    let entry = Entry { wide: 3.4, head: 0.85, frame: "Front", lamps: true, ..ENTRY };
    let low = Win { panes: Panes::Tee(3), frame: "Front", deep: 0.14, bar: 0.10, ..WIN };
    let street = Street { wall: "Front", head: 0.45, end: 0.0, bay: (i.l + PIER) / c.len() as f64, pier: PIER, shop: &shop, entry, win: &low, sill: 0.5, ..STREET };
    let street = if kind == 1 { Street { bay: 0.0, end: -PIER / 2.0, back: street.bay, win_wide: c[0][1] - c[0][0], ..street } } else { street };
    k.street(&[i], &street, GH, 0.0);
    if s.main() { let m = inner[inner.len() / 2]; k.marquee(&i, m, 0.0, 3.4, 1.45 + deep, 0.34, "Front") }
    k.grid(&i, &Grid { mat: "Front", u: [0.0, i.l], z: [GH, high], cols: &inner, rows: &[[GH + 0.45, high - 0.25]], win: &low, ..GRID });
    if kind == 1 { for (j, c) in inner.iter().enumerate() { if !(s.main() && j == inner.len() / 2) { k.awning(&i, [c[0] + 0.08, c[1] - 0.08], 0.0, GH - 1.0, 1.15, 0.62, "Awning") } } }
    if deep > 0.0 {
        k.strip(s, "Base", Some([END, l - END]), -deep, 0.0, high, false);
        for (u, a, b) in [(END, 0.0, -deep), (l - END, -deep, 0.0)] { k.m.quad("Base", s.at(u, a, 0.0), s.at(u, b, 0.0), s.at(u, b, high), s.at(u, a, high)) }
        if k.m.near() { for c in &c { let m = (c[0] + c[1]) / 2.0; k.bx(s, "Glow", [m - 0.17, m + 0.17], [-0.57, -0.23], [high - 0.75, high - 0.3], "t"); k.bx(s, "Front", [m - 0.03, m + 0.03], [-0.43, -0.37], [high - 0.3, high], "tb") } }
    }
    for u in axes(&c) {
        let p = [u - PIER / 2.0, u + PIER / 2.0];
        if deep > 0.0 { post(k, &i, "Base", [p[0] - END, p[1] - END], [0.0, 0.10], [0.0, high]) } else { post(k, s, "Base", p, [0.0, 0.12], [0.0, high]) }
        column(k, s, u, if deep > 0.0 { 0.27 } else { 0.32 }, 0.42, [0.0, high]);
    }
}
fn corner_pier(k: &mut Kit, s: &Side, u: V2, high: f64) {
    post(k, s, "Base", u, [0.0, OUT], [0.0, high]);
    // (a little wider than the pier, or their sides would lie in one plane)
    let v = [if u[0] > 0.01 { u[0] - 0.03 } else { u[0] }, if u[1] < s.l - 0.01 { u[1] + 0.03 } else { u[1] }];
    post(k, s, "Foot", v, [OUT, OUT + 0.08], [0.0, 0.9]);
    if k.m.mid() { k.strip(s, "Foot", Some(reach(s, v, OUT)), OUT - 0.03, OUT + 0.08, 0.9, true) }
    joints(k, s, u, OUT, [0.9, high]);
}
/// A round column on its block, `r` thick, its middle `w` in front of the wall.
fn column(k: &mut Kit, s: &Side, u: f64, w: f64, r: f64, z: V2) {
    if !k.m.mid() { k.bx(s, "Stone", [u - r, u + r], [w - r, w + r], z, "bt"); return }
    let (z0, z1) = (z[0] + 0.90, z[1] - 0.62);
    let p = s.p(u, w);
    let n = if k.lean > 1 { 8 } else { k.m.pick(14, 8, 4) };
    let ring = |r: f64| ngon(p[0], p[1], r, n, 0.5);
    k.bx(s, "Foot", [u - r * 1.32, u + r * 1.32], [w - r * 1.32, w + r * 1.32], [z[0], z0], "b");
    let fine = k.m.near() && k.lean < 2;
    if fine { k.m.prism("Stone", &ring(r * 1.2), z0, z0 + 0.24, Some("Stone"), None) }
    k.m.loft("Stone", &ring(r), &ring(r * 0.86), z0, z1);
    // (its capital: two scrolls under a slab)
    k.m.loft("Stone", &ring(r * 0.86), &ring(r * 1.12), z1, z1 + 0.40);
    if fine { for x in [u - r * 1.02, u + r * 1.02] { k.bx(s, "Stone", [x - 0.15, x + 0.15], [w - r * 0.7, w + r * 1.12], [z1 + 0.06, z1 + 0.36], "") } }
    k.bx(s, "Stone", [u - r * 1.25, u + r * 1.25], [w - r * 1.25, w + r * 1.25], [z1 + 0.40, z[1]], "");
}
/// Poles that lean out over the entrance, each with a flag.
fn flags(k: &mut Kit, s: &Side, z: f64) {
    if !k.m.mid() { return }
    let c = cols(s);
    let m = c[c.len() / 2];
    let mut at = vec![m[0] - PIER / 2.0, m[1] + PIER / 2.0];
    if c.len() >= 5 { let b = c[1][0] - c[0][0]; at.extend([at[0] - b, at[1] + b]) }
    for (i, u) in at.into_iter().enumerate() { flag(k, s, u, 0.9, z, if i < 2 { "Canopy" } else { "Awning" }) }
}
fn flag(k: &mut Kit, s: &Side, u: f64, w: f64, z: f64, mat: &str) {
    let (p, q) = (s.at(u, w, z), s.at(u, 2.3, z + 3.6));
    k.beam(p, q, 0.09, "Brass");
    let (a, b, down) = (lerp(p, q, 0.38), lerp(p, q, 0.98), [0.0, 0.0, -1.9]);
    k.m.quad(mat, a, add(a, down), add(b, down), b);
    k.m.quad(mat, b, add(b, down), add(a, down), a);
}

// ------------------------------------------------------------------------------------------------------------ the cut corner
/// The entrance in the cut corner: an arch of two floors between two columns.
fn portal(k: &mut Kit, s: &Side) {
    let (l, high) = (s.l, GH + FL - BEAM);
    let tall = l > 4.4;
    for u in [[0.0, 0.35], [l - 0.35, l]] { corner_pier(k, s, u, high) }
    let e = if tall { 1.35 } else { 0.6 };
    let (u, door) = ([e, l - e], 3.7);
    let arch = Hole { u, z: [door + 0.55, high - 0.45], arch: ((l - 2.0 * e) / 2.0).min(2.2) };
    let way = hole(u, 0.0, door);
    k.panel_with(s, "Base", "Front", [0.0, l], [0.0, high], 0.0, &[way, arch]);
    k.entrance(s, &way, 0.0, "Base", &Entry { frame: "Front", cover: Cover::Metal("Front"), lamps: false, ..ENTRY });
    k.win(s, &arch, 0.0, "Base", &Win { panes: Panes::Leaves(4), frame: "Front", deep: 0.35, bar: 0.10, over: Over::Ring("Stone", 0.42), ..WIN });
    if tall { for u in [0.84, l - 0.84] { column(k, s, u, 0.32, 0.42, [0.0, high]) } }
}
/// The clock over the entrance: a stone gable with a round head that stands up behind the cornice, and a dial that shines at night.
fn clock(k: &mut Kit, s: &Side, z0: f64, z1: f64) {
    let l = s.l;
    // (in front of the course over the attic)
    let w = 0.46;
    gable(k, s, [0.0, l], w, [z0, z1], l * 0.17);
    let r = (l * 0.27).min((z1 - z0) * 0.42);
    let c = [l / 2.0, z1 - r * 0.75];
    disc(k, s, "Front", c, r * 1.18, w + 0.04);
    disc(k, s, "Dial", c, r, w + 0.08);
    if !k.m.mid() { return }
    // ten past ten
    let mut hand = |t: f64, from: f64, to: f64, wide: f64| {
        let (d, o) = ([t.sin(), t.cos()], [t.cos(), -t.sin()]);
        let q = |a: f64, b: f64| s.at(c[0] + d[0] * a * r + o[0] * b * r, w + 0.12, c[1] + d[1] * a * r + o[1] * b * r);
        k.m.quad("Iron", q(from, -wide), q(from, wide), q(to, wide), q(to, -wide));
    };
    hand(-0.96, -0.12, 0.58, 0.055);
    hand(1.05, -0.12, 0.82, 0.045);
    for i in 0..12 { hand(std::f64::consts::PI * i as f64 / 6.0, 0.86, 0.97, if i % 3 == 0 { 0.05 } else { 0.025 }) }
}
/// The parapet over the middle of a long front: a step up, and on it a small gable with a round boss.
fn shield(k: &mut Kit, s: &Side, u: V2, z: f64, edge: f64) {
    let c = (u[0] + u[1]) / 2.0;
    k.bx(s, "Base", u, [-0.42, 0.16], [z, edge + 0.35], "b");
    k.bx(s, "Stone", [u[0] - 0.1, u[1] + 0.1], [-0.5, 0.28], [edge + 0.35, edge + 0.53], "");
    gable(k, s, [c - 2.6, c + 2.6], 0.18, [z, edge + 1.0], 0.95);
    if k.m.mid() { disc(k, s, "Stone", [c, edge + 0.75], 0.88, 0.22); disc(k, s, "Panel", [c, edge + 0.75], 0.62, 0.28) }
}
/// A block of stone on the wall, `w1` in front of it, with a round head: from `z[0]` to `z[1]`, and `rise` higher in the middle.
fn gable(k: &mut Kit, s: &Side, u: V2, w1: f64, z: V2, rise: f64) {
    let w0 = -0.5;
    k.bx(s, "Base", u, [w0, w1], z, "bt");
    let half = (u[1] - u[0]) / 2.0;
    let mid = u[0] + half;
    let big = (half * half + rise * rise) / (2.0 * rise);
    let t = (half / big).min(1.0).asin();
    let n = k.m.pick(14, 8, 4);
    let bend = |r: f64| (0..=n).map(|i| { let q = -t + 2.0 * t * i as f64 / n as f64; [mid + (big + r) * q.sin(), z[1] + rise - big + (big + r) * q.cos()] }).collect::<Vec<V2>>();
    let (i, o) = (bend(0.0), bend(0.26));
    for w in [w1, w0] {
        let mut p: Vec<V3> = i.iter().map(|p| s.at(p[0], w, p[1])).collect();
        if w == w1 { p.reverse() }
        k.m.poly("Base", &p);
    }
    // (a coping that follows it, a little forward)
    let (a, b) = (w0 - 0.08, w1 + 0.16);
    let q = |p: V2, w: f64| s.at(p[0], w, p[1]);
    for j in 0..n {
        k.m.quad("Stone", q(o[j], b), q(o[j + 1], b), q(o[j + 1], a), q(o[j], a));
        k.m.quad("Stone", q(i[j], b), q(i[j + 1], b), q(o[j + 1], b), q(o[j], b));
        if k.m.mid() { k.m.quad("Stone", q(i[j + 1], a), q(i[j], a), q(o[j], a), q(o[j + 1], a)); k.m.quad("Stone", q(i[j + 1], b), q(i[j], b), q(i[j], w1), q(i[j + 1], w1)) }
    }
    for (p, r, right) in [(i[0], o[0], false), (i[n], o[n], true)] { let v = [q(p, a), q(p, b), q(r, b), q(r, a)]; if right { k.m.quad("Stone", v[1], v[0], v[3], v[2]) } else { k.m.quad("Stone", v[0], v[1], v[2], v[3]) } }
}

// ------------------------------------------------------------------------------------------------------------ the floors
/// The two windows of each bay.
fn pairs(c: &[V2]) -> Vec<V2> { let c: Vec<V2> = c.iter().map(|c| [c[0] + 0.03, c[1] - 0.03]).collect(); split(&c, 2, 0.36) }
fn halves(k: &mut Kit, s: &Side, c: &[V2], z: V2) { for c in c { let m = (c[0] + c[1]) / 2.0; k.quad(s, "Wall", [m - 0.18, m + 0.18], z, 0.01) } }
const TWIN: Win = Win { panes: Panes::Tee(2), deep: 0.24, sill: "Stone", over: Over::Lintel("Stone", 0.24), bar: 0.09, ..WIN };
/// The floors between base and cornice: two windows a bay between pilasters; in the strong bays one, in cut stone.
fn floors(k: &mut Kit, s: &Side, z: V2, f: std::ops::Range<i32>) {
    let rows = k.rows(f.start, f.end, SILL, HEAD);
    let twin = if k.lean > 1 { Win { sill: "", over: Over::None, ..TWIN } } else { TWIN };
    if s.cut() {
        for u in [[0.0, 0.35], [s.l - 0.35, s.l]] { post(k, s, "Stone", u, [0.0, FLAT], z) }
        let win = Win { over: Over::Hood("Stone"), panes: Panes::Tee(if s.l > 4.4 { 4 } else { 2 }), ..TWIN };
        k.grid(s, &Grid { mat: "Base", u: s.span(0.0), z, cols: &[[s.l * 0.17, s.l * 0.83]], rows: &rows, win: &win, apron: "Panel", ..GRID });
        return;
    }
    for p in parts(s) {
        if p.strong { stone_bays(k, s, &p, z, &rows); continue }
        // (on the largest the two are one hole behind a strip of wall)
        let cols = if k.lean > 1 && k.m.near() { halves(k, s, &p.cols, z); p.cols.clone() } else { pairs(&p.cols) };
        k.grid(s, &Grid { u: [if p.u[0] < 0.01 { s.u0(0.0) } else { p.u[0] }, p.u[1]], z, cols: &cols, rows: &rows, win: &twin, apron: if s.street() { "Panel" } else { "" }, ..GRID });
        for (u, on) in [([0.0, END - 0.1], p.u[0] < 0.01), ([s.l - END + 0.1, s.l], p.u[1] > s.l - 0.01)] { if on { post(k, s, "Stone", u, [0.0, FLAT], z); joints(k, s, u, FLAT, z) } }
        if s.street() { for u in axes(&p.cols) { post(k, s, "Stone", [u - 0.45, u + 0.45], [0.0, FLAT], z) } }
    }
}
/// Strong bays: a wall of cut stone in front of the others, with one tall framed window a bay.
fn stone_bays(k: &mut Kit, s: &Side, p: &Part, z: V2, rows: &[V2]) {
    let one: Vec<V2> = p.cols.iter().map(|c| { let (m, h) = ((c[0] + c[1]) / 2.0, ((c[1] - c[0]) / 2.0 - 0.35).min(1.60)); [m - h, m + h] }).collect();
    let win = Win { panes: Panes::Tee(3), deep: 0.34, over: Over::Hood("Stone"), trim: "Stone", trim_w: 0.24, ..TWIN };
    k.grid(s, &Grid { mat: "Base", u: reach(s, p.u, FLAT), z, w: FLAT, cols: &one, rows, win: &win, ..GRID });
    cheeks(k, s, "Base", p.u, [0.0, FLAT], z);
    joints(k, s, [p.u[0], one[0][0] - 0.5], FLAT, z);
    joints(k, s, [one[one.len() - 1][1] + 0.5, p.u[1]], FLAT, z);
    for u in axes(&p.cols) { post(k, s, "Stone", [u - 0.42, u + 0.42], [FLAT, FLAT + 0.20], z) }
}
/// The attic: small windows by twos between short pilasters.
fn top_floor(k: &mut Kit, s: &Side, z: V2, f: std::ops::Range<i32>) {
    let rows = k.rows(f.start, f.end, 1.25, 3.05);
    let win = Win { panes: Panes::Leaves(2), sill: "Stone", ..WIN };
    if s.cut() { k.quad(s, "Base", s.span(0.0), z, 0.0); return }
    let c = cols(s);
    let two = if k.lean > 1 && k.m.near() { halves(k, s, &c, z); c.clone() } else { pairs(&c) };
    k.grid(s, &Grid { u: s.span(0.0), z, cols: &two, rows: &rows, win: &win, ..GRID });
    for u in [[0.0, END - 0.1], [s.l - END + 0.1, s.l]] { post(k, s, "Stone", u, [0.0, 0.14], z) }
    if s.street() { for u in axes(&c) { post(k, s, "Stone", [u - 0.45, u + 0.45], [0.0, 0.14], z) } }
}
/// The hall over the cornice: windows with round heads as high as it, between pilasters.
fn hall(k: &mut Kit, s: &Side, z: V2, f: std::ops::Range<i32>) {
    let c = spread(s.l, 0.9, 4.6, 3.3);
    let holes: Vec<Hole> = c.iter().map(|c| Hole { u: *c, z: [z[0] + 1.15, z[1] - 0.85], arch: ((c[1] - c[0]) / 2.0).min((z[1] - z[0]) * 0.36) }).collect();
    k.panel(s, "Wall", s.span(0.0), z, 0.0, &holes);
    let win = Win { panes: Panes::Leaves(4), deep: 0.32, sill: "Stone", over: Over::Ring("Stone", 0.32), bar: 0.10, ..WIN };
    for h in &holes {
        k.win(s, h, 0.0, "Wall", &win);
        // (its floors are galleries behind the glass)
        for g in f.start + 1..f.end { let y = k.z(g); k.quad(s, "Frame", h.u, [y - 0.32, y + 0.32], -0.27) }
    }
    let mut at = axes(&c);
    at.extend([0.42, s.l - 0.42]);
    for u in at { post(k, s, "Stone", [(u - 0.42).max(0.0), (u + 0.42).min(s.l)], [0.0, 0.16], [z[0], z[1] - 0.35]) }
}
/// The great cornice: a frieze, brackets under a deep slab.
fn cornice(k: &mut Kit, ss: &[Side], z: f64, w: f64) -> f64 {
    let t = band(k, ss, "Stone", z, &[[0.16, w + 0.12], [0.50, w + 0.04], [0.16, w + 0.18], [0.14, w + 0.30]]);
    let t = k.steps(ss, "Cap", t, w, &[[0.40, 0.26]]);
    if k.m.mid() { for s in ss {
        let n = (s.l / if k.lean > 1 { 1.6 } else { 1.05 }).round().max(1.0);
        let at: Vec<f64> = (0..n as usize).map(|i| (i as f64 + 0.5) * s.l / n).collect();
        k.row(s, "Cap", &at, w + 0.26, t - 0.34, [0.34, 0.34, 0.62]);
    } }
    let t = k.steps(ss, "Cap", t, w, &[[0.26, 1.00], [0.18, 1.14], [0.10, 1.22]]);
    for s in ss { k.strip(s, "Cap", None, -0.05, w, t, true) }
    t
}
/// The parapet as a balustrade: posts over the pilasters, balusters before a darker wall between them.
fn parapet(k: &mut Kit, s: &Side, z: V2) {
    let c = cols(s);
    let mut at = vec![END / 2.0];
    at.extend(axes(&c));
    at.push(s.l - END / 2.0);
    for w in at.windows(2) {
        let u = [w[0] + 0.45, w[1] - 0.45];
        k.quad(s, "Panel", u, [z[0] + 0.12, z[1] - 0.05], 0.012);
        if k.m.near() && k.lean < 1 { let n = ((u[1] - u[0]) / 0.42).round(); for i in 0..n as usize { let x = u[0] + (i as f64 + 0.5) * (u[1] - u[0]) / n; k.bx(s, "Stone", [x - 0.09, x + 0.09], [0.0, 0.12], [z[0] + 0.12, z[1] - 0.04], "bkt") } }
    }
}
