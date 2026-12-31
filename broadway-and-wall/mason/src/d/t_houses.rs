//! STACKED HOUSES, after 56 Leonard Street, New York (Herzog & de Meuron, 2016), as one calm block: a foot of three floors of
//! stone that fills the lot, a straight shaft of floors of pale concrete with glass between them, whose balconies stand over
//! each other in every second bay, one or two low houses on top that step in alike on all sides, and a glass lantern under a
//! metal roof. One shape, one street level. `Lot::under`: a wing of it, a plain block of the same floors under a flat roof.
use crate::curtain::{fronts, sheet, Foot, Front};
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot, Tray};

/// the lobby's height and every other floor's: a wing's are the same, so its floors go on in the tower's
const GH: f64 = 6.2;
const FL: f64 = 3.55;
/// floors of stone at the foot, the lobby with them: as many on every lot, so that a wing's cornice meets the tower's
const BASE: i32 = 3;
/// how far the foot stands inside its lot, and how far a balcony comes out of the shaft
const EDGE: f64 = 0.3;
const OUT: f64 = 1.10;
/// a slab: from how far under its floor to how far over it, and how far in front of the glass
const SLAB: V2 = [-0.30, 0.14];
const LIP: f64 = 0.32;
/// a pane of glass and a bay of the foot, about
const PANE: f64 = 1.5;
const BAY: f64 = 4.6;

type R4 = [f64; 4];

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (x, y, n) = (lot.w / 2.0, lot.d / 2.0, (lot.floors as i32).max(1));
    let slim = lot.w.min(lot.d);
    let ground = grow([-x, -y, x, y], -EDGE);
    let low = BASE.min(n);
    foot(&mut k, ground, low);
    if lot.under {
        if n > low {
            house(&mut k, ground, [low, n]);
            if slim > 9.0 { balconies(&mut k, ground, [low + 1, n], |s| s.street()) }
        }
        let (r, wall) = if n > low { (grow(ground, LIP), "Slab") } else { (ground, "Stone") };
        let z = edge(&mut k, r, n, wall);
        let q = grow(r, -0.5);
        if q[2] - q[0] > 2.0 && q[3] - q[1] > 2.0 { k.info.trays.push(Tray { x0: q[0], y0: q[1], x1: q[2], y1: q[3], z: z + 0.02 }) }
        return k.info;
    }
    edge(&mut k, ground, low, "Stone");
    // the shaft, and the low houses on it: one on a lower or a slender tower, else two; each as far in on all sides
    let shaft = grow([-x, -y, x, y], -(slim * 0.05).clamp(1.25, 2.2));
    let ups: &[i32] = if n < 34 { &[3] } else if slim < 18.0 || n < 46 || k.z(n) < 4.0 * slim { &[4] } else { &[4, 3] };
    let step = (slim * 0.075).clamp(1.5, 3.4);
    let top = n - ups.iter().sum::<i32>();
    house(&mut k, shaft, [low, top]);
    balconies(&mut k, shaft, [low + 1, top], |_| true);
    edge(&mut k, grow(shaft, LIP), top, "Slab");
    let (mut r, mut f) = (shaft, top);
    for u in ups {
        r = grow(r, -step);
        house(&mut k, r, [f, f + u]);
        f += u;
        edge(&mut k, grow(r, LIP), f, "Slab");
    }
    lantern(&mut k, r, shaft, f);
    k.info
}

/// The foot: the lobby, tall glass between piers of stone with the doors in the middle of the main front, over it two floors
/// of wide windows between the same piers, and a cornice.
fn foot(k: &mut Kit, r: R4, low: i32) {
    let ring = block(r, 0.0);
    k.area(&ring, low);
    let pier = 0.9;
    let b = Foot { stone: "Stone", metal: "Metal", bay: BAY, pier, head: 0.95,
        door: Entry { wide: 3.4, head: 1.5, frame: "Metal", glass: "Lobby", cover: Cover::Metal("Metal"), ..ENTRY }, ceiling: "Soffit", pave: "Paving", apron: "Metal", ..crate::curtain::FOOT };
    crate::curtain::foot(k, &ring, crate::curtain::Corner::default(), &b, 1, 1, 0.0);
    let ss = sides(&ring);
    if low < 2 { return }
    let (z0, z1) = (GH, k.z(low));
    let rows = k.rows(1, low, 0.62, 3.02);
    let win = Win { panes: Panes::Leaves(3), deep: 0.32, frame: "Metal", bar: 0.07, ..WIN };
    for s in &ss {
        // (the lobby's own bays: curtain.rs hall)
        let n = (s.l / BAY).round().max(1.0) as usize;
        let n = if s.main() && n % 2 == 0 && n > 2 && s.l / (n + 1) as f64 > 3.4 { n + 1 } else { n };
        let each = s.l / n as f64;
        let half = pier.min(each * 0.3);
        let cols: Vec<V2> = (0..n).map(|i| [each * i as f64 + if i == 0 { half.max(0.46) } else { half / 2.0 }, each * (i + 1) as f64 - if i + 1 == n { half.max(0.46) } else { half / 2.0 }]).collect();
        k.windows(s, &Grid { mat: "Stone", u: [0.0, s.l], z: [z0, z1], cols: &cols, rows: &rows, win: &win, ..GRID });
        // (the piers stand a little out of the wall)
        if k.m.mid() { for i in 0..=n { let u = [if i == 0 { s.u0(0.10) } else { cols[i - 1][1] + 0.06 }, if i == n { s.u1(0.10) } else { cols[i][0] - 0.06 }]; k.bx(s, "Stone", u, [0.0, 0.10], [0.0, z1 - 0.42], "kbt") } }
    }
    k.ledge(&ss, "Stone", z0 - 0.22, 0.0, &[[0.34, 0.18]]);
    k.ledge(&ss, "Stone", z1 - 0.42, 0.0, &[[0.22, 0.12], [0.34, 0.36]]);
}

/// Floors `f0` to `f1` of a house: glass from floor to ceiling, and the edge of a slab over every floor.
fn house(k: &mut Kit, r: R4, [f0, f1]: [i32; 2]) {
    if f1 <= f0 { return }
    let ring = block(r, 0.0);
    k.area(&ring, f1 - f0);
    let zs: Vec<f64> = (f0..=f1).map(|f| k.z(f)).collect();
    for f in &fronts(&ring, PANE, true) { wall(k, f, &zs, f0) }
}
/// One front of it, from slab to slab; `f0`: the floor it starts on.
fn wall(k: &mut Kit, f: &Front, zs: &[f64], f0: i32) {
    let s = f.s;
    let v = |i: usize| (f0 as f64 + i as f64) * FL;
    let last = zs.len() - 1;
    let (z0, z1) = (zs[0], zs[last]);
    if k.m.near() { for i in 0..last { sheet(k, f, "Glass", [0, f.n], [zs[i], zs[i + 1]], [v(i) + 0.80, v(i) + 3.46], 0.0) } }
    else { sheet(k, f, "Glass", [0, f.n], [z0, z1], [v(0), v(last)], 0.0) }
    for z in &zs[1..] { slab(k, &s, [z + SLAB[0], z + SLAB[1]]) }
    // thin uprights between the panes, a stronger one at every second
    if !k.m.mid() { return }
    for i in 0..=f.n {
        let u = f.u(i);
        if i == 0 || i == f.n {
            let u = if i == 0 { [s.u0(0.10), 0.16] } else { [s.l - 0.16, s.u1(0.10)] };
            k.bx(&s, "Metal", u, [-0.02, 0.10], [z0, z1], "kbt");
        } else if k.m.near() { if i % 2 == 0 { k.bx(&s, "Metal", [u - 0.06, u + 0.06], [0.0, 0.16], [z0, z1], "kbt") } else { k.quad(&s, "Metal", [u - 0.03, u + 0.03], [z0, z1], 0.03) } }
        else if i % 2 == 0 { k.quad(&s, "Metal", [u - 0.07, u + 0.07], [z0, z1], 0.05) }
    }
}
/// The edge of a slab: its face, its top and its underside.
fn slab(k: &mut Kit, s: &Side, z: V2) {
    // (from afar one slope from the foot of its face to the back of its top, which hides as much)
    if k.m.l == 2 { let (a, b) = (s.span(LIP), s.span(0.0)); return k.m.quad("Slab", s.at(a[0], LIP, z[0]), s.at(a[1], LIP, z[0]), s.at(b[1], 0.0, z[1]), s.at(b[0], 0.0, z[1])) }
    k.quad(s, "Slab", s.span(LIP), z, LIP);
    k.strip(s, "Slab", None, 0.0, LIP, z[1], true);
    if k.m.near() { k.strip(s, "Soffit", None, 0.0, LIP, z[0], false) }
}

/// Balconies a bay wide in every second bay, the same on every floor, and none beside a corner.
fn balconies(k: &mut Kit, r: R4, [f0, f1]: [i32; 2], on: impl Fn(&Side) -> bool) {
    let wide = (2.6 + (r[2] - r[0] + r[3] - r[1]) * 0.032).clamp(3.3, 5.8);
    for s in sides(&block(r, 0.0)) {
        if !on(&s) { continue }
        let n = ((s.l / wide / 2.0 - 0.5).round() * 2.0 + 1.0).max(if s.l > 14.5 { 5.0 } else { 3.0 }) as i32;
        let b = s.l / n as f64;
        for f in f0..f1 { for i in (1..n).step_by(2) { balcony(k, &s, [b * i as f64 + 0.18, b * (i + 1) as f64 - 0.18], k.z(f)) } }
    }
}
fn balcony(k: &mut Kit, s: &Side, u: V2, z: f64) {
    let (a, b) = (z + SLAB[0], z + SLAB[1]);
    let top = b + 1.0;
    let side = |k: &mut Kit, mat: &str, z: V2| for (u, x, y) in [(u[0], 0.0, OUT), (u[1], OUT, 0.0)] { k.m.quad(mat, s.at(u, x, z[0]), s.at(u, y, z[0]), s.at(u, y, z[1]), s.at(u, x, z[1])) };
    if k.m.l == 2 {
        // (a closed box: its floor and what stands on it, as one lid)
        k.quad(s, "BalF", u, [a, top], OUT);
        // (on a very large building the front alone)
        if k.lean > 1 { return }
        k.strip(s, "BalT", Some(u), 0.0, OUT, top - 0.3, true);
        side(k, "BalF", [a, top]);
        return;
    }
    if k.m.l == 1 {
        k.quad(s, "Slab", u, [a, b], OUT);
        k.strip(s, "Slab", Some(u), LIP, OUT, b, true);
        k.quad(s, "Rail", u, [b, top], OUT);
        k.m.quad("Rail", s.at(u[1], OUT, b), s.at(u[0], OUT, b), s.at(u[0], OUT, top), s.at(u[1], OUT, top));
        side(k, "BalF", [a, top]);
        for (u, x, y) in [(u[0], OUT, 0.0), (u[1], 0.0, OUT)] { k.m.quad("Rail", s.at(u, x, b), s.at(u, y, b), s.at(u, y, top), s.at(u, x, top)) }
        return;
    }
    k.bx(s, "Slab", u, [LIP, OUT], [a, b], "kb");
    k.strip(s, "Soffit", Some(u), LIP, OUT, a, false);
    rail(k, &[s.p(u[0] + 0.05, 0.0), s.p(u[0] + 0.05, OUT - 0.05), s.p(u[1] - 0.05, OUT - 0.05), s.p(u[1] - 0.05, 0.0)], b);
}
/// A rail of clear glass with a thin metal cap along a path (outside on the right hand).
fn rail(k: &mut Kit, p: &[V2], z: f64) {
    let (h, t) = (1.0, 0.05);
    for w in p.windows(2) {
        let (a, b) = (w[0], w[1]);
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        if l < 0.2 { continue }
        k.m.quad("Rail", at(a, z), at(b, z), at(b, z + h), at(a, z + h));
        k.m.quad("Rail", at(b, z), at(a, z), at(a, z + h), at(b, z + h));
        // (the metal cap; on a very large building only along the front)
        if k.m.near() && (k.lean < 2 || l > OUT + 0.1) { let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, 0.0]; k.m.obox("Metal", [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0, z + h], d, [-d[1], d[0], 0.0], [0.0, 0.0, 1.0], l + t, 0.08, 0.06, "blr") }
    }
}

/// The roof over floor `f`: paving, and a parapet that stands on the last slab, or on the stone of the foot. Returns its level.
fn edge(k: &mut Kit, r: R4, f: i32, wall: &str) -> f64 {
    let z = k.z(f) + SLAB[1] - 0.01;
    k.roof(&block(r, 0.0), z, 0.95, wall, wall, "Paving", true);
    z
}
/// What ends the tower: a glass room two or three floors high on the last house `r`, six tenths as wide as the shaft, between
/// posts as pale as the slabs, under a low roof of metal.
fn lantern(k: &mut Kit, r: R4, shaft: R4, f: i32) {
    let z = k.z(f) + SLAB[1] - 0.01;
    k.info.eaves = z;
    let (wide, on) = ((shaft[2] - shaft[0]).min(shaft[3] - shaft[1]), (r[2] - r[0]).min(r[3] - r[1]));
    let r = grow(r, -((on - wide * 0.6) / 2.0).max(1.0));
    let high = (wide * 0.29).clamp(5.4, 10.6);
    let n = (high / FL).round().max(2.0);
    let end = z + high;
    let v = |i: f64| (f as f64 + i) * FL;
    for f in &fronts(&block(r, 0.0), PANE, true) {
        let s = f.s;
        if k.m.near() { for i in 0..n as i32 { let (a, b) = (z + high * i as f64 / n, z + high * (i + 1) as f64 / n); sheet(k, f, "Glass", [0, f.n], [a, b], [v(i as f64) + 0.80, v(i as f64) + 3.46], 0.0); if i > 0 { k.quad(&s, "Metal", s.span(0.04), [a - 0.06, a + 0.06], 0.04) } } }
        else { sheet(k, f, "Glass", [0, f.n], [z, end], [v(0.0), v(n)], 0.0) }
        for i in 0..=f.n {
            let (u, d) = (f.u(i), 0.30);
            if i == 0 { k.bx(&s, "Slab", [s.u0(d), 0.30], [0.0, d], [z, end], "kbt") }
            else if i == f.n { k.bx(&s, "Slab", [s.l - 0.30, s.u1(d)], [0.0, d], [z, end], "kbt") }
            else if i % 2 == 0 { if k.m.l == 2 { k.quad(&s, "Slab", [u - 0.17, u + 0.17], [z, end], 0.05) } else { k.bx(&s, "Slab", [u - 0.17, u + 0.17], [0.0, d], [z, end], "kbt") } }
            else if k.m.near() { k.quad(&s, "Metal", [u - 0.03, u + 0.03], [z, end], 0.03) }
        }
    }
    let out = 0.55;
    let (o, a, b) = (block(grow(r, out), 0.0), end - 0.35, end + 0.60);
    let under: Vec<V3> = o.iter().rev().map(|p| at(*p, a)).collect();
    k.m.poly("Soffit", &under);
    k.m.prism("Cap", &o, a, b, None, None);
    let half = (r[2] - r[0]).min(r[3] - r[1]) / 2.0;
    let up = half * 0.24;
    let lid = k.hip(r, b, out, half * 0.62, up, "Cap", "Cap", 1.5);
    let lid: Vec<V3> = block(lid, 0.0).iter().map(|p| at(*p, b + up)).collect();
    k.m.poly("Cap", &lid);
}
