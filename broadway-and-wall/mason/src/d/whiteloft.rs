//! WHITE LOFT BUILDING, after the loft buildings of lower Fifth Avenue, New York, 1905: piers of white glazed terracotta with one
//! wide three-part window between two of them on every floor, an iron and glass front of two floors under them, an arcade over
//! them and a deep copper cornice. Shapes: the cornice all round; a colonnade set back above it; a round corner under a dome.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 4.9;
const FL: f64 = 3.7;
/// a window from the floor: its sill and its head
const SILL: f64 = 0.85;
const HEAD: f64 = 3.15;
/// from pier to pier; how wide a pier is, and one at a corner; how far they stand in front of the windows' wall
const BAY: f64 = 5.4;
const PIER: f64 = 0.95;
const END: f64 = 1.25;
const OUT: f64 = 0.30;
/// the floors of the iron front
const BASE: i32 = 2;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(BASE);
    let (hw, hd, n) = (lot.w / 2.0 - 0.45, lot.d / 2.0 - 0.45, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let up = if lot.shape == 2 { match n { 0..=6 => 1, 7..=13 => 2, _ => 3 } } else { 0 };
    let main = n - up;
    let r = if lot.shape == 3 { (slim * 0.16).clamp(1.7, 3.4) } else { 0.0 };
    let plan = [-hw, -hd, hw, hd];
    let ring = if r > 0.0 { rounded(plan, [0.0, r, 0.0, 0.0], k.m.pick(8, 4, 3)) } else { block(plan, 0.0) };
    let ss = sides(&ring);
    let (bow, flat): (Vec<Side>, Vec<Side>) = ss.iter().copied().partition(|s| s.o[0].abs() > 1e-6 && s.o[1].abs() > 1e-6);
    // the arcade: the last two floors (one where there are too few, three at the top of a tower)
    let arc = if main - BASE < 2 { 1 } else if main >= 18 { 3 } else { 2 };
    let (shaft, roof) = (main - arc, k.z(main));

    for s in &flat { ground(&mut k, s, lot.ground) }
    corner_ground(&mut k, &bow, lot.ground);
    let mut z = band(&mut k, &ss, "Stone", GH + FL - 0.10, OUT, &[[0.16, 0.08], [0.16, 0.26], [0.20, 0.46], [0.10, 0.54]]);
    // the shaft, with a course round it where a tower would be too long without: over its first floors, then by thirds
    let mut stops = vec![];
    if shaft - BASE >= 7 { stops.push(BASE + 2) }
    if shaft - BASE >= 16 { let one = (shaft - BASE - 2) / 3; stops.extend([BASE + 2 + one, shaft - one]) }
    stops.push(shaft);
    let mut f = BASE;
    for g in stops {
        if g <= f { continue }
        let y = k.z(g);
        for s in &flat { floors(&mut k, s, [z, y], f..g, f == BASE && g < shaft) }
        curve(&mut k, &bow, [z, y], f..g);
        z = band(&mut k, &ss, "Stone", y - 0.12, OUT, &[[0.14, 0.08], [0.20, 0.28], [0.10, 0.34]]);
        f = g;
    }
    for s in &flat { arcade(&mut k, s, [z, roof], shaft..main) }
    curve(&mut k, &bow, [z, roof], shaft..main);
    let top = cornice(&mut k, &ss, roof, OUT);
    k.roof(&ring, roof, top - roof + 0.25, "Rear", "Stone", "Roof", up > 0);
    k.area(&ring, main);
    // over the middle of a long front the parapet stands up
    if up == 0 { for s in &flat { if s.street() { for p in parts(s) { if p.strong && p.u[0] > 0.01 && p.u[1] < s.l - 0.01 { attic(&mut k, s, p.u, top) } } } } }
    if r > 0.0 { dome(&mut k, [hw - r, r - hd], r, roof, top + 1.5) }
    if up > 0 {
        let i = (slim * 0.12).clamp(1.3, 2.6);
        let r = block([-hw + i, -hd + i, hw - i, hd - i], 0.0);
        let z1 = k.z(n);
        let ss = sides(&r);
        for s in &ss { colonnade(&mut k, s, [roof, z1], main..n) }
        let t = k.steps(&ss, "Stone", z1 - 0.30, 0.0, &[[0.30, 0.24]]);
        let t = k.steps(&ss, "Cap", t, 0.20, &[[0.16, 0.12], [0.18, 0.50], [0.12, 0.62]]);
        k.roof(&r, z1, t - z1 + 0.35, "Wall", "Stone", "Roof", false);
        k.area(&r, up);
    }
    k.info
}

/// The wide window of a bay (on a very large building without the smallest parts), and the window of a strong bay.
fn wide(k: &Kit) -> Win<'static> { Win { panes: Panes::Chicago, deep: 0.22, sill: if k.lean > 1 { "" } else { "Stone" }, bar: if k.lean > 1 { 0.09 } else { 0.13 }, ..WIN } }
const PAIR: Win = Win { deep: 0.24, sill: "Stone", over: Over::Key("Stone", 0.30), ..WIN };

// ------------------------------------------------------------------------------------------------------------ the bays
/// The openings of a front from pier to pier.
fn cols(l: f64) -> Vec<V2> {
    let n = round_even((l - 2.0 * END + PIER) / BAY).max(1.0) as usize;
    let b = (l - 2.0 * END + PIER) / n as f64;
    (0..n).map(|i| { let u = END + b * i as f64; [u, u + b - PIER] }).collect()
}
/// A piece of a front: from where to where, and its openings. A strong one stands forward and has its windows by twos.
struct Part { u: V2, cols: Vec<V2>, strong: bool }
/// A long street front has strong bays at its ends and in its middle.
fn parts(s: &Side) -> Vec<Part> {
    let c = cols(s.l);
    let n = c.len();
    let mark = |i: usize| s.street() && n >= 9 && { let (e, m) = (1 + n / 20, if n % 2 == 1 { 1 + 2 * (n / 15) } else { 2 }); i < e || i >= n - e || (i >= (n - m) / 2 && i < (n + m) / 2) };
    let mut out: Vec<Part> = vec![];
    for (i, u) in c.iter().enumerate() {
        match out.last_mut() { Some(p) if p.strong == mark(i) => p.cols.push(*u), _ => out.push(Part { u: *u, cols: vec![*u], strong: mark(i) }) }
    }
    let last = out.len() - 1;
    for (i, p) in out.iter_mut().enumerate() {
        // (the strong one has the piers beside it)
        let more = if p.strong { PIER } else { 0.0 };
        p.u = [if i == 0 { 0.0 } else { p.cols[0][0] - more }, if i == last { s.l } else { p.cols[p.cols.len() - 1][1] + more }];
        if p.strong { p.cols = p.cols.iter().flat_map(|c| split(&[[c[0] + 0.15, c[1] - 0.15]], 2, 1.15)).collect() }
    }
    out
}
/// From end to end of a layer `w` out: round the corner where it reaches one.
fn reach(s: &Side, u: V2, w: f64) -> V2 { [if u[0] < 0.01 { s.u0(w) } else { u[0] }, if u[1] > s.l - 0.01 { s.u1(w) } else { u[1] }] }
/// The two sides of what stands out from `w[0]` to `w[1]`, where it does not end at a corner of the building.
fn cheeks(k: &mut Kit, s: &Side, mat: &str, u: V2, w: V2, z: V2) {
    if !k.m.mid() { return }
    // (a little into the wall: no light between the two)
    let (q, w) = (|u: f64, w: f64, z: f64| s.at(u, w, z), [w[0] - 0.03, w[1]]);
    if u[0] > 0.01 { k.m.quad(mat, q(u[0], w[0], z[0]), q(u[0], w[1], z[0]), q(u[0], w[1], z[1]), q(u[0], w[0], z[1])) }
    if u[1] < s.l - 0.01 { k.m.quad(mat, q(u[1], w[1], z[0]), q(u[1], w[0], z[0]), q(u[1], w[0], z[1]), q(u[1], w[1], z[1])) }
}
/// A course in front of the piers, closed above and below back to the wall between them.
fn band(k: &mut Kit, ss: &[Side], mat: &str, z: f64, w: f64, prof: &[V2]) -> f64 {
    let t = k.steps(ss, mat, z, w, prof);
    for s in ss { k.strip(s, mat, None, -0.05, w, t, true); if k.m.mid() { k.strip(s, mat, None, -0.05, w, z, false) } }
    t
}
/// A strip of terracotta in front of a wall.
fn post(k: &mut Kit, s: &Side, mat: &str, u: V2, w: V2, z: V2) {
    k.quad(s, mat, reach(s, u, w[1]), z, w[1]);
    cheeks(k, s, mat, u, w, z)
}
/// The piers between openings and at the corners. Those at the corners, and all of them in a `heavy` part, are in courses of cut
/// blocks; the others have a sunk panel the whole way up.
fn piers(k: &mut Kit, s: &Side, u: V2, c: &[V2], z: V2, heavy: bool) {
    for i in 0..=c.len() {
        let p = [if i == 0 { u[0] } else { c[i - 1][1] }, if i == c.len() { u[1] } else { c[i][0] }];
        if p[1] - p[0] < 0.05 { continue }
        post(k, s, "Wall", p, [0.0, OUT], z);
        if !k.m.near() || k.lean > 1 { continue }
        if heavy || p[0] < 0.01 || p[1] > s.l - 0.01 { joints(k, s, p, z) } else { for x in [p[0] + 0.10, p[1] - 0.24] { k.bx(s, "Stone", [x, x + 0.14], [OUT, OUT + 0.06], z, "kbt") } }
    }
}
fn joints(k: &mut Kit, s: &Side, u: V2, z: V2) {
    if k.lean > 1 { return }
    let n = ((z[1] - z[0]) / 0.62).round().max(1.0);
    for i in 1..n as usize { let y = z[0] + (z[1] - z[0]) * i as f64 / n; k.quad(s, "Panel", reach(s, u, OUT), [y - 0.04, y + 0.04], OUT + 0.006) }
}

// ------------------------------------------------------------------------------------------------------------ the floors
/// At the back the terracotta only turns the corners; between them is brick.
fn back(k: &mut Kit, s: &Side, z: V2, rows: &[V2], win: &Win) {
    k.grid(s, &Grid { mat: "Rear", u: s.span(0.0), z, cols: &cols(s.l), rows, win, ..GRID });
    ledges(k, s, &cols(s.l), rows);
    for u in [[0.0, END - 0.15], [s.l - END + 0.15, s.l]] { post(k, s, "Wall", u, [0.0, OUT], z); if k.m.near() { joints(k, s, u, z) } }
}
/// The sills from far away: the light that lies on them, as one strip a floor.
fn ledges(k: &mut Kit, s: &Side, c: &[V2], rows: &[V2]) { if !k.m.mid() { for r in rows { k.strip(s, "Stone", Some([c[0][0], c[c.len() - 1][1]]), -0.22, 0.0, r[0], true) } } }
/// The floors between base and arcade.
fn floors(k: &mut Kit, s: &Side, z: V2, f: std::ops::Range<i32>, heavy: bool) {
    let (rows, wide, apron) = (k.rows(f.start, f.end, SILL, HEAD), wide(k), relief(k));
    if !s.street() { back(k, s, z, &rows, &wide); return }
    for p in parts(s) {
        if p.strong {
            k.grid(s, &Grid { u: reach(s, p.u, OUT), z, w: OUT, cols: &p.cols, rows: &rows, win: &PAIR, apron, ..GRID });
            cheeks(k, s, "Wall", p.u, [0.0, OUT], z);
            continue;
        }
        k.grid(s, &Grid { u: p.u, z, cols: &p.cols, rows: &rows, win: &wide, apron, ..GRID });
        ledges(k, s, &p.cols, &rows);
        piers(k, s, p.u, &p.cols, z, heavy);
        plaques(k, s, &p.cols, &rows);
    }
}
/// The panel under a window: from further off in one paint, as light as its plaques make it.
fn relief(k: &Kit) -> &'static str { if k.m.near() && k.lean < 2 { "Panel" } else { "Relief" } }
/// The relief between two windows that stand over each other: three plaques, as wide as the three lights.
fn plaques(k: &mut Kit, s: &Side, c: &[V2], rows: &[V2]) {
    if !k.m.near() || k.lean > 1 { return }
    for r in rows.windows(2) { for c in c {
        let w = c[1] - c[0];
        for x in [[0.05, 0.20], [0.26, 0.74], [0.80, 0.95]] { k.bx(s, "Stone", [c[0] + w * x[0], c[0] + w * x[1]], [0.0, 0.06], [r[0][1] + 0.30, r[1][0] - 0.30], "kb") }
    } }
}
/// The last floors: windows with panels between them, behind one arch a bay.
fn arcade(k: &mut Kit, s: &Side, z: V2, f: std::ops::Range<i32>) {
    if !s.street() { floors(k, s, z, f, false); return }
    let (foot, crown) = (k.z(f.start) + SILL - 0.25, k.z(f.end) - 0.85);
    let (mut rows, wide, apron) = (k.rows(f.start, f.end, SILL, HEAD), wide(k), relief(k));
    let last = rows.len() - 1;
    rows[last][1] = crown + 0.10;
    for p in parts(s) {
        k.grid(s, &Grid { u: p.u, z, cols: &p.cols, rows: &rows, win: if p.strong { &WIN } else { &wide }, apron, ..GRID });
        if !p.strong { plaques(k, s, &p.cols, &rows) }
        arches(k, s, p.u, &p.cols, z, [foot, crown]);
    }
}
/// An arch `h` from left to right, `r` outside its edge.
fn bend(h: &Hole, n: usize, r: f64) -> Vec<V2> {
    let half = h.w() / 2.0;
    let big = (half * half + h.arch * h.arch) / (2.0 * h.arch);
    let t = (half / big).min(1.0).asin();
    (0..=n).map(|i| { let q = -t + 2.0 * t * i as f64 / n as f64; [h.mid() + (big + r) * q.sin(), h.z[1] - big + (big + r) * q.cos()] }).collect()
}
/// Terracotta in front of a wall with an arch over each opening of it, a ring of stones round each and a boss between two.
fn arches(k: &mut Kit, s: &Side, u: V2, c: &[V2], z: V2, open: V2) {
    let [foot, crown] = open;
    let holes: Vec<Hole> = c.iter().map(|c| Hole { u: *c, z: open, arch: ((c[1] - c[0]) / 2.0).min((crown - foot) * 0.45) }).collect();
    k.panel(s, "Wall", reach(s, u, OUT), z, OUT, &holes);
    cheeks(k, s, "Wall", u, [0.0, OUT], z);
    if k.m.near() { if u[0] < 0.01 { joints(k, s, [0.0, c[0][0]], z) } if u[1] > s.l - 0.01 { joints(k, s, [c[c.len() - 1][1], s.l], z) } }
    let n = k.m.pick(12, 6, 4);
    for (i, h) in holes.iter().enumerate() {
        let spring = crown - h.arch;
        let ring = (h.w() * 0.12).clamp(0.2, 0.34);
        let (a, b) = (bend(h, n, 0.0), bend(h, n, ring));
        let q = |p: V2, w: f64| s.at(p[0], w, p[1]);
        for j in 0..n {
            k.m.quad("Stone", q(a[j], OUT + 0.05), q(a[j + 1], OUT + 0.05), q(b[j + 1], OUT + 0.05), q(b[j], OUT + 0.05));
            if k.m.mid() { k.m.quad("Wall", q(a[j + 1], OUT + 0.05), q(a[j], OUT + 0.05), q(a[j], -0.03), q(a[j + 1], -0.03)) }
        }
        if k.m.mid() { for (u, a, b) in [(h.u[0], OUT, -0.03), (h.u[1], -0.03, OUT)] { k.m.quad("Wall", s.at(u, a, foot), s.at(u, b, foot), s.at(u, b, spring), s.at(u, a, spring)) } }
        k.bx(s, "Stone", [h.mid() - ring * 0.6, h.mid() + ring * 0.6], [OUT, OUT + 0.20], [crown - 0.12, crown + 0.52], "k");
        // the stone two arches rise from, and a boss between them
        let Some(next) = holes.get(i + 1) else { continue };
        let (a, b) = (h.u[1], next.u[0]);
        k.bx(s, "Stone", [a - 0.06, b + 0.06], [OUT - 0.1, OUT + 0.10], [spring - 0.32, spring], "k");
        if k.m.near() { for (r, w, mat) in [(0.52, 0.07, "Panel"), (0.34, 0.13, "Stone")] {
            let r = r * (h.w() / 4.4).clamp(0.45, 1.0);
            let q: Vec<V3> = ngon((a + b) / 2.0, crown - 0.62, r, 10, 0.5).iter().map(|p| s.at(p[0], OUT + w, p[1])).collect();
            k.m.poly(mat, &q);
        } }
    }
}

// ------------------------------------------------------------------------------------------------------------ the street
/// The iron front of two floors: shops or a lobby below, wide windows over them, between piers of terracotta or in its arches.
fn ground(k: &mut Kit, s: &Side, kind: u8) {
    let (c, z2, l) = (cols(s.l), GH + FL, s.l);
    if !s.street() {
        let low = Win { panes: Panes::Leaves(3), sill: "Stone", ..WIN };
        back(k, s, [0.0, z2], &[[1.3, GH - 0.9], [GH + SILL, GH + HEAD]], &low);
        return;
    }
    let shop = Shop { frame: "Front", foot: "Foot", awning: if kind == 2 { "Awning" } else { "" }, ..SHOP };
    let entry = Entry { wide: 3.0, head: 0.95, frame: "Front", stone: if kind == 1 { "Stone" } else { "" }, cover: Cover::Metal("Front"), lamps: kind == 1, ..ENTRY };
    let low = Win { panes: Panes::Tee(4), frame: "Front", deep: 0.14, bar: 0.10, ..WIN };
    let street = Street { wall: "Front", head: 0.45, shop: &shop, entry, win: &low, sill: 0.55, ..STREET };
    let street = if kind == 1 { Street { bay: 0.0, end: END - PIER / 2.0, back: (l - 2.0 * END + PIER) / c.len() as f64, win_wide: c[0][1] - c[0][0], ..street } } else { Street { bay: BAY, pier: PIER, end: END, ..street } };
    k.street(&[*s], &street, GH, 0.0);
    k.grid(s, &Grid { mat: "Front", u: s.span(0.0), z: [GH, z2], cols: &c, rows: &[[GH + 0.45, z2 - 0.50]], win: &low, ..GRID });
    if kind == 3 { arches(k, s, [0.0, l], &c, [0.0, z2], [0.0, z2 - 0.55]) } else {
        piers(k, s, [0.0, l], &c, [0.0, z2], true);
        k.quad(s, "Wall", s.span(OUT), [z2 - 0.50, z2], OUT);
        if k.m.mid() { k.strip(s, "Wall", None, -0.03, OUT, z2 - 0.50, false) }
    }
    for i in 0..=c.len() { foot(k, s, [if i == 0 { 0.0 } else { c[i - 1][1] }, if i == c.len() { l } else { c[i][0] }], z2, kind < 3) }
}
/// The granite foot of a pier, and the bracket under the cornice over it.
fn foot(k: &mut Kit, s: &Side, u: V2, top: f64, bracket: bool) {
    // (a little wider than the pier, or their sides would lie in one plane)
    let v = [if u[0] > 0.01 { u[0] - 0.03 } else { u[0] }, if u[1] < s.l - 0.01 { u[1] + 0.03 } else { u[1] }];
    post(k, s, "Foot", v, [0.0, OUT + 0.08], [0.0, 0.95]);
    if k.m.mid() { k.strip(s, "Foot", Some(reach(s, v, OUT)), -0.03, OUT + 0.08, 0.95, true) }
    if !bracket || !k.m.mid() || u[1] - u[0] < 0.6 { return }
    let c = (u[0] + u[1]) / 2.0;
    k.bx(s, "Stone", [c - 0.25, c + 0.25], [OUT, OUT + 0.38], [top - 0.62, top - 0.10], "kt");
    k.bx(s, "Stone", [c - 0.19, c + 0.19], [OUT, OUT + 0.20], [top - 1.25, top - 0.62], "kt");
}

// ------------------------------------------------------------------------------------------------------------ the round corner
/// The walls of the round corner, each with the part of it the curved window takes; the rest is pier.
fn bent(bow: &[Side]) -> Vec<(Side, V2)> {
    let long: f64 = bow.iter().map(|s| s.l).sum();
    let mut from = 0.0;
    bow.iter().map(|s| { let u = [cl(long * 0.14 - from, 0.0, s.l), cl(long * 0.86 - from, 0.0, s.l)]; from += s.l; (*s, u) }).collect()
}
/// One curved window a floor between two piers.
fn curve(k: &mut Kit, bow: &[Side], z: V2, f: std::ops::Range<i32>) {
    let win = Win { panes: Panes::One, bar: 0.05, ..wide(k) };
    for (s, u) in bent(bow) {
        if u[0] > 0.01 { post(k, &s, "Wall", [0.0, u[0]], [0.0, OUT], z) }
        if u[1] < s.l - 0.01 { post(k, &s, "Wall", [u[1], s.l], [0.0, OUT], z) }
        if u[1] - u[0] < 0.05 { continue }
        let mut y = z[0];
        for (i, r) in k.rows(f.start, f.end, SILL, HEAD).iter().enumerate() {
            k.quad(&s, if i > 0 { "Panel" } else { "Wall" }, s.span(0.0), [y, r[0]], 0.0);
            k.win(&s, &hole(u, r[0], r[1]), 0.0, "Wall", &win);
            y = r[1];
        }
        k.quad(&s, "Wall", s.span(0.0), [y, z[1]], 0.0);
    }
}
/// The iron front round the corner, with the corner's own door.
fn corner_ground(k: &mut Kit, bow: &[Side], kind: u8) {
    let z2 = GH + FL;
    let low = Win { panes: Panes::One, bar: 0.06, frame: "Front", deep: 0.14, ..WIN };
    let long: f64 = bow.iter().map(|s| s.l).sum();
    let mut from = 0.0;
    for (s, u) in bent(bow) {
        for p in [[0.0, u[0]], [u[1], s.l]] { if p[1] - p[0] > 0.01 { post(k, &s, "Wall", p, [0.0, OUT], [0.0, z2]); foot(k, &s, p, z2, false) } }
        k.quad(&s, "Wall", s.span(OUT), [z2 - 0.50, z2], OUT);
        let door = from < long / 2.0 + 0.05 && from + s.l > long / 2.0 - 0.05;
        from += s.l;
        if u[1] - u[0] < 0.05 { continue }
        if k.m.mid() { k.strip(&s, "Wall", None, -0.03, OUT, z2 - 0.50, false) }
        let mut y = 0.0;
        for r in [[if door { 0.12 } else { 0.55 }, GH - 0.95], [GH + 0.45, z2 - 0.50]] {
            k.quad(&s, "Front", s.span(0.0), [y, r[0]], 0.0);
            k.win(&s, &hole(u, r[0], r[1]), 0.0, "Front", &low);
            y = r[1];
        }
        k.quad(&s, if kind > 1 { "Board" } else { "Front" }, s.span(0.04), [GH - 0.90, GH - 0.35], 0.04);
        if door { k.door(&s, [u[0] + 0.02, u[1] - 0.02], 0.0, 2.6, 0.06, "Front", "Shop", 1) }
        if kind == 2 {
            // (an awning that goes round: wider at its edge than at the wall)
            let (o, hi, lo) = (1.15, GH - 0.95, GH - 1.57);
            let q = |w: f64, z: f64| { let e = if w > 0.1 { s.span(w) } else { u }; [s.at(e[0], w, z), s.at(e[1], w, z)] };
            let (a, b, c) = (q(0.0, hi), q(o, lo), q(o, lo - 0.24));
            k.m.quad("Awning", b[0], b[1], a[1], a[0]);
            if k.m.mid() { k.m.quad("Awning", c[0], c[1], b[1], b[0]) }
            if k.m.near() { k.m.quad("Awning", a[0], a[1], b[1], b[0]); k.m.quad("Awning", b[0], b[1], c[1], c[0]) }
        }
    }
}
/// A small copper dome over the round corner: a drum with a window in each side, ribs, a ball on top.
fn dome(k: &mut Kit, c: V2, r: f64, z0: f64, z1: f64) {
    let n = k.m.pick(24, 12, 8);
    let ring = |r: f64| ngon(c[0], c[1], r, n, 0.5);
    k.m.prism("Wall", &ring(r), z0, z1, None, None);
    let ss = sides(&ring(r));
    if k.m.mid() { for i in (0..n).step_by(k.m.pick(2, 1, 1)) { let s = ss[i]; k.pane(&s, "Glass", [s.l * 0.12, s.l * 0.88], [z1 - 1.30, z1 - 0.35], 0.02, 0.0) } }
    let z = k.steps(&ss, "Cap", z1, 0.0, &[[0.16, 0.14], [0.14, 0.30]]);
    // (a quarter of an ellipse, a little higher than wide)
    let m = k.m.pick(7, 4, 2);
    let at = |i: usize| { let a = std::f64::consts::FRAC_PI_2 * i as f64 / m as f64; ((r + 0.05) * a.cos().max(0.07), z + r * 0.95 * a.sin()) };
    for i in 0..m { let (p, q) = (at(i), at(i + 1)); k.m.loft("Cap", &ring(p.0), &ring(q.0), p.1, q.1) }
    let tip = at(m).1;
    if k.m.near() { for j in 0..8 { let t = std::f64::consts::FRAC_PI_4 * j as f64; let (x, y) = (t.cos(), t.sin()); for i in 0..m - 1 { let (p, q) = (at(i), at(i + 1)); let f = |p: (f64, f64)| [c[0] + x * p.0, c[1] + y * p.0, p.1]; k.beam(f(p), f(q), 0.14, "Cap") } } }
    // (the ball: short and stout, no needle)
    let b = cl(r * 0.17, 0.22, 0.46);
    let n = k.m.pick(8, 6, 4);
    let ball = |x: f64| ngon(c[0], c[1], b * x, n, 0.5);
    if k.m.near() {
        let prof = [[0.55, -0.1], [0.55, 0.8 * b], [1.0, 1.3 * b], [1.0, 1.9 * b], [0.5, 2.4 * b]];
        for p in prof.windows(2) { k.m.loft("Cap", &ball(p[0][0]), &ball(p[1][0]), tip + p[0][1], tip + p[1][1]) }
        let q: Vec<V3> = ball(0.5).iter().map(|p| [p[0], p[1], tip + 2.4 * b]).collect();
        k.m.poly("Cap", &q);
    } else { k.m.prism("Cap", &ball(0.9), tip - 0.1, tip + 2.3 * b, Some("Cap"), None) }
    // the free roof beside it: the larger of the two pieces
    if let Some(t) = k.info.trays.last_mut() {
        let (x, y) = (c[0] - r - 0.5, c[1] + r + 0.5);
        if (x - t.x0) * (t.y1 - t.y0) > (t.x1 - t.x0) * (t.y1 - y) { t.x1 = t.x1.min(x) } else { t.y0 = t.y0.max(y) }
    }
}

// ------------------------------------------------------------------------------------------------------------ the top
/// The floors above the cornice: windows by threes between columns.
fn colonnade(k: &mut Kit, s: &Side, z: V2, f: std::ops::Range<i32>) {
    let (c, apron) = (split(&cols(s.l), 3, 0.55), "Panel");
    let rows = k.rows(f.start, f.end, 0.70, HEAD - 0.10);
    k.grid(s, &Grid { u: s.span(0.0), z, cols: &c, rows: &rows, win: &Win { sill: "Stone", ..WIN }, apron, ..GRID });
    for i in 0..=c.len() {
        let p = [if i == 0 { 0.0 } else { c[i - 1][1] }, if i == c.len() { s.l } else { c[i][0] }];
        let p = if p[1] - p[0] > 0.6 { p } else { [p[0] + 0.12, p[1] - 0.12] };
        post(k, s, "Stone", p, [0.0, 0.18], [z[0], z[1] - 0.3]);
    }
}
/// The parapet over a strong part of the front: a block with a coping, a higher one on its middle, a boss on it.
fn attic(k: &mut Kit, s: &Side, u: V2, z: f64) {
    let (mid, half) = ((u[0] + u[1]) / 2.0, (u[1] - u[0]) / 2.0);
    let mut y = z - 0.1;
    for (h, high) in [(half, 1.15), (half * 0.6, 0.95)] {
        k.bx(s, "Wall", [mid - h, mid + h], [-0.45, OUT], [y, y + high], "b");
        k.bx(s, "Stone", [mid - h - 0.12, mid + h + 0.12], [-0.55, OUT + 0.14], [y + high, y + high + 0.2], "");
        y += high + 0.2;
    }
    if k.m.near() { for (r, w, mat) in [(0.80, 0.08, "Stone"), (0.56, 0.14, "Panel")] { let q: Vec<V3> = ngon(mid, z + 1.15, r, 12, 0.5).iter().map(|p| s.at(p[0], OUT + w, p[1])).collect(); k.m.poly(mat, &q) } }
}
/// The crown: a frieze, then copper: brackets under a deep corona, and a row of low shells along its edge.
fn cornice(k: &mut Kit, ss: &[Side], z: f64, w: f64) -> f64 {
    let t = band(k, ss, "Stone", z - 0.12, w, &[[0.12, 0.10], [0.30, 0.04]]);
    let t = k.steps(ss, "Cap", t, w, &[[0.18, 0.18], [0.42, 0.26]]);
    if k.m.mid() { for s in ss {
        let n = (s.l / if k.lean > 1 { 1.5 } else { 0.95 }).round().max(1.0);
        let at: Vec<f64> = (0..n as usize).map(|i| (i as f64 + 0.5) * s.l / n).collect();
        k.row(s, "Cap", &at, w + 0.26, t - 0.40, [0.26, 0.40, 0.66]);
    } }
    let t = band(k, ss, "Cap", t, w, &[[0.22, 1.04], [0.16, 1.18], [0.10, 1.26]]);
    if k.m.mid() { for s in ss {
        let l = s.span(w + 1.1);
        let n = ((l[1] - l[0]) / 0.60).round().max(1.0);
        k.bx(s, "Cap", l, [w + 1.06, w + 1.18], [t, t + 0.14], "blr");
        if k.m.near() && k.lean < 2 { for i in 0..n as usize {
            // (a low round shell, seen from both sides)
            let u = l[0] + (i as f64 + 0.5) * (l[1] - l[0]) / n;
            let leaf = [[u - 0.27, t + 0.13], [u + 0.27, t + 0.13], [u + 0.20, t + 0.26], [u, t + 0.33], [u - 0.20, t + 0.26]].map(|p| s.at(p[0], w + 1.12, p[1]));
            k.m.poly("Cap", &leaf);
            k.m.poly("Cap", &[leaf[4], leaf[3], leaf[2], leaf[1], leaf[0]]);
        } }
    } }
    t
}
