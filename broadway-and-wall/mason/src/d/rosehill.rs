//! DARK BRICK TOWER, after Rose Hill, East 29th Street, New York, 2020: charcoal brick piers in close rows, bronze panels with
//! chevrons between the windows, tall bronze shopfronts, and a parapet cut in points. Shapes: three small steps at the top; a
//! sheer tower; close rows of windows that turn the street corner, in the same brick and bronze as the rest.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.4;
const FL: f64 = 3.35;
/// from pier to pier, a pier and how far it stands out
const PITCH: f64 = 3.05;
const PIER: f64 = 0.72;
const OUT: f64 = 0.30;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.30 - OUT, lot.d / 2.0 - 0.30 - OUT, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let set = (slim * 0.065).clamp(1.0, 2.0);
    let each = if n >= 34 { 3 } else if n >= 18 { 2 } else { 1 };
    let steps = if lot.shape == 1 { (((slim - 6.5) / (2.0 * set)) as i32).clamp(0, 3).min((n - 4) / each).max(0) } else { 0 };
    let main = n - steps * each;
    let base = if main >= 7 { 2 } else { 1 };
    k.foot(base);
    let q = [-hw, -hd, hw, hd];
    let glazed = lot.shape == 3 && slim > 8.5;
    let ring = block(q, 0.0);
    let ss = sides(&ring);
    foot(&mut k, &ss, lot.ground, base);
    let z = k.ledge(&ss, "Bronze", k.z(base) - 0.26, 0.0, &[[0.12, OUT + 0.10], [0.16, OUT + 0.18]]);
    for s in &ss { shaft(&mut k, s, z, base..main, glazed) }
    crown(&mut k, &ring, &ss, main, steps == 0);
    k.area(&ring, main);
    for i in 1..=steps {
        let ring = block(grow(q, -set * i as f64), 0.0);
        let ss = sides(&ring);
        let f = main + (i - 1) * each;
        let z = k.z(f);
        for s in &ss { shaft(&mut k, s, z, f..f + each, false) }
        crown(&mut k, &ring, &ss, f + each, i == steps);
        k.area(&ring, each);
    }
    k.info
}
fn bays(s: &Side) -> (usize, f64, f64) {
    let e = PIER * 0.75;
    let n = round_even((s.l - 2.0 * e) / PITCH).max(1.0) as usize;
    (n, (s.l - 2.0 * e) / n as f64, e)
}
/// where the piers stand: broader ones at the corners
fn piers(s: &Side) -> Vec<V2> {
    let (n, b, e) = bays(s);
    let h = PIER / 2.0;
    (0..=n).map(|i| { let u = e + b * i as f64; if i == 0 { [s.u0(OUT), e + h] } else if i == n { [s.l - e - h, s.u1(OUT)] } else { [u - h, u + h] } }).collect()
}
fn openings(s: &Side) -> Vec<V2> { let (n, b, e) = bays(s); (0..n).map(|i| { let u = e + b * i as f64; [u + PIER / 2.0 + 0.04, u + b - PIER / 2.0 - 0.04] }).collect() }
/// so many bays at the street corner have closer windows
fn corner(s: &Side) -> V2 { let (n, b, e) = bays(s); let t = if n >= 7 { 2.0 } else { 1.0 }; if s.main() { [e + b * (n as f64 - t), s.l] } else { [0.0, e + b * t] } }

/// Some floors: windows between brick piers with bronze between the floors.
fn shaft(k: &mut Kit, s: &Side, z0: f64, f: Range<i32>, glazed: bool) {
    let z = [z0, k.z(f.end)];
    let street = s.street();
    let turn = if glazed && street { Some(corner(s)) } else { None };
    let free = |u: &V2| turn.is_none_or(|t| u[1] <= t[0] + PIER || u[0] >= t[1] - PIER);
    let cols: Vec<V2> = openings(s).into_iter().filter(|c| turn.is_none_or(|t| (c[0] + c[1]) / 2.0 < t[0] || (c[0] + c[1]) / 2.0 > t[1])).collect();
    let rows = k.rows(f.start, f.end, 0.62, 2.88);
    let win = Win { panes: if street { Panes::Part(0.5) } else { Panes::One }, frame: "Frame", deep: 0.22, bar: 0.07, ..WIN };
    let u = match turn { Some(t) if s.main() => [s.u0(0.0), t[0]], Some(t) => [t[1], s.u1(0.0)], None => s.span(0.0) };
    k.windows(s, &Grid { u, z, cols: &cols, rows: &rows, win: &win, apron: if street { "Bronze" } else { "" }, ..GRID });
    for p in piers(s).iter().filter(|p| free(p)) {
        k.pier(s, "Wall", *p, [0.0, OUT], z, false);
        // a slim rib up the middle of each
        if street && k.m.near() && k.lean < 2 { let c = (p[0].max(0.0) + p[1].min(s.l)) / 2.0; k.bx(s, "Wall", [c - 0.13, c + 0.13], [OUT, OUT + 0.10], z, "kbt") }
    }
    // (from afar the piers are flat: the two at the ends keep a side, or one sees past them)
    if k.m.l == 2 && turn.is_none() { let p = piers(s); if p.len() > 1 { k.cheeks(s, "Wall", [p[0][1], p[p.len() - 1][0]], [0.0, OUT], z) } }
    if street && k.m.near() { for r in rows.iter().skip(1) { for c in &cols { chevrons(k, s, *c, r[0] - 0.92, 0.80) } } }
    if let Some(t) = turn { bow(k, s, t, z, f) }
}
/// Two chevrons on a bronze panel, one over the other.
fn chevrons(k: &mut Kit, s: &Side, u: V2, z: f64, h: f64) {
    let c = (u[0] + u[1]) / 2.0;
    let q = |x: f64, y: f64| s.at(x, 0.025, z + y);
    let t = 0.14;
    for y in if k.lean > 0 { vec![0.22] } else { vec![0.06, 0.36] } {
        let up = h * 0.40;
        for (a, b) in [(u[0] + 0.06, c), (u[1] - 0.06, c)] { let f = [q(a, y), q(b, y + up), q(b, y + up + t), q(a, y + t)]; if a < b { k.m.poly("Pale", &f) } else { k.m.poly("Pale", &[f[1], f[0], f[3], f[2]]) } }
    }
}
/// The corner: windows that turn it, half as far apart as the others, between slim piers of the same brick. As much brick and as
/// much bronze as anywhere on the wall, so that it is the wall's own colour from afar.
fn bow(k: &mut Kit, s: &Side, t: V2, z: V2, f: Range<i32>) {
    let w = OUT + 0.02;
    let c = if s.main() { Side { e: [0.0, 1.0], ..s.part(t[0] + PIER / 2.0, s.l) } } else { Side { e: [1.0, 0.0], ..s.part(0.0, t[1] - PIER / 2.0) } };
    let u = c.span(w);
    let n = ((c.l / 1.5).round().max(2.0)) as usize;
    let cols = split(&[if s.main() { [0.04, c.l + w - 0.30] } else { [-w + 0.30, c.l - 0.04] }], n, 0.34);
    let rows = k.rows(f.start, f.end, 0.62, 2.88);
    k.windows(&c, &Grid { u, z, w, cols: &cols, rows: &rows, win: &Win { panes: Panes::One, frame: "Frame", deep: 0.20, bar: 0.07, ..WIN }, apron: "Bronze", ..GRID });
    if k.m.near() { let q = Side { a: c.p(0.0, w), ..c }; for r in rows.iter().skip(1) { for u in &cols { chevrons(k, &q, *u, r[0] - 0.92, 0.80) } } }
    // its free end, back to the wall
    let x = if s.main() { 0.0 } else { c.l };
    let q = [c.at(x, w, z[0]), c.at(x, 0.0, z[0]), c.at(x, 0.0, z[1]), c.at(x, w, z[1])];
    if s.main() { k.m.poly("Wall", &[q[1], q[0], q[3], q[2]]) } else { k.m.poly("Wall", &q) }
}
/// The top of a tier: brick that ends in points over a bronze screen, the last one tall.
fn crown(k: &mut Kit, ring: &[V2], ss: &[Side], f: i32, last: bool) {
    let z = k.z(f);
    let high = if last { 2.5 } else { 1.0 };
    let y = k.ledge(ss, "Bronze", z - 0.10, 0.0, &[[0.14, OUT + 0.06]]);
    k.roof(ring, z, y + high * 0.72 - z, "Wall", "Bronze", "Roof", !last);
    let t = y + high * 0.72 + 0.10;
    for s in ss {
        if last && k.m.mid() { for c in openings(s) {
            // a screen of bronze ribs between the piers
            k.quad(s, "Bronze", [c[0], c[1]], [y + 0.12, t - 0.24], 0.03);
            if k.m.near() && s.street() { for i in 0..3 { chevrons(k, s, c, y + 0.10 + 0.50 * i as f64, 0.80) } }
        } }
        for p in piers(s) {
            let u = [p[0].max(if s.main() { s.u0(OUT) } else { 0.36 }), p[1]];
            if !k.m.mid() { if last { k.quad(s, "Wall", u, [z, t], OUT) } continue }
            let h = if last { 0.85 } else { 0.35 };
            k.bx(s, "Wall", u, [-0.36, OUT], [y, t + h * 0.4], "b");
            // its pointed tip
            let (a, b, e) = (s.p((u[0] + u[1]) / 2.0, (OUT - 0.36) / 2.0), (u[1] - u[0]) / 2.0, (OUT + 0.36) / 2.0);
            let v = |x: f64, w: f64, z: f64| { let q = [a[0] + s.d[0] * x + s.o[0] * w, a[1] + s.d[1] * x + s.o[1] * w]; at(q, z) };
            let (z0, z1) = (t + h * 0.4, t + h);
            k.m.quad("Bronze", v(-b, e, z0), v(b, e, z0), v(0.0, 0.0, z1), v(0.0, 0.0, z1 + 0.001));
            k.m.quad("Bronze", v(b, e, z0), v(b, -e, z0), v(0.0, 0.0, z1), v(0.0, 0.0, z1 + 0.001));
            k.m.quad("Bronze", v(b, -e, z0), v(-b, -e, z0), v(0.0, 0.0, z1), v(0.0, 0.0, z1 + 0.001));
            k.m.quad("Bronze", v(-b, -e, z0), v(-b, e, z0), v(0.0, 0.0, z1), v(0.0, 0.0, z1 + 0.001));
        }
    }
}
/// The street floors: brick piers on dark granite, bronze and glass between them. 1: a lobby; 2: shops; 3: shops two floors tall.
fn foot(k: &mut Kit, ss: &[Side], ground: u8, base: i32) {
    let top = k.z(base) - 0.26;
    let two = ground == 3 && base > 1;
    let head = GH - 0.45;
    for s in ss {
        let c = openings(s);
        let mid = if s.main() { c.len() / 2 } else { usize::MAX };
        let u = s.span(0.0);
        let win = Win { panes: Panes::Leaves(2), frame: "Bronze", deep: 0.22, bar: 0.08, ..WIN };
        if !s.street() {
            let rows = [vec![[1.2, 3.8]], k.rows(1, base, 0.62, 2.88)].concat();
            k.windows(s, &Grid { mat: "Wall", u, z: [0.0, top], cols: &c, rows: &rows, win: &win, ..GRID });
        } else {
            let y = if two { top - 0.35 } else { head };
            let holes: Vec<Hole> = c.iter().enumerate().map(|(i, c)| hole(*c, if ground == 1 && i != mid { 0.55 } else { 0.0 }, y)).collect();
            k.panel(s, "Granite", u, [0.0, if two { top } else { GH }], 0.0, &holes);
            for (i, h) in holes.iter().enumerate() {
                if i == mid {
                    // the door in a tall frame of bronze
                    k.entrance(s, &hole(h.u, 0.0, y), 0.0, "Bronze", &Entry { frame: "Bronze", lamps: false, cover: Cover::Metal("Bronze"), ..ENTRY });
                    if !k.m.near() { k.cheeks(s, "Bronze", h.u, [-0.3, 0.0], [0.0, y]) }
                } else if ground == 1 { k.win(s, h, 0.0, "Granite", &Win { panes: Panes::Tee(2), ..win }) }
                else {
                    let low = if two { GH - 0.35 } else { y };
                    k.shop(s, &hole(h.u, 0.0, low), 0.0, "Granite", &Shop { frame: "Bronze", foot: "Granite", board: "Board", deep: 0.30, pane: 1.2, awning: if ground == 2 { "Awning" } else { "" }, ..SHOP }, if i % 2 == 0 { Some(0.25) } else { None });
                    if two {
                        k.quad(s, "Bronze", h.u, [low, GH + 0.32], -0.12);
                        if k.m.mid() { k.strip(s, "Bronze", Some(h.u), -0.30, -0.12, GH + 0.32, true); k.cheeks(s, "Granite", h.u, [-0.34, 0.0], [low, y]); k.strip(s, "Granite", Some(h.u), -0.34, 0.0, y, false) }
                        k.win(s, &hole(h.u, GH + 0.32, y), -0.05, "Bronze", &Win { panes: Panes::Leaves(2), ..win });
                    }
                }
            }
            if base > 1 && !two {
                k.windows(s, &Grid { mat: "Granite", u, z: [GH, top], cols: &c, rows: &k.rows(1, base, 0.55, 2.80), win: &win, apron: "Bronze", ..GRID });
                if k.m.mid() { for c in &c { k.quad(s, "Bronze", *c, [GH - 0.30, GH + 0.34], 0.02) } }
            }
        }
        for p in piers(s) {
            k.pier(s, "Wall", p, [0.0, OUT], [0.9, top], false);
            let o = OUT + 0.05;
            let q = [if p[0] < 0.0 { s.u0(o) } else { p[0] - 0.04 }, if p[1] > s.l { s.u1(o) } else { p[1] + 0.04 }];
            k.pier(s, "Granite", q, [0.0, o], [0.0, 0.9], true);
        }
    }
}
