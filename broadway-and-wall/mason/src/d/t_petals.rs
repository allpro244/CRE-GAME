//! ROUND BALCONIES, after the brick apartment towers of Manhattan with round corners, from the 1930s to the 1960s: one block of
//! brick piers that run its whole height, between them on every floor a balcony behind a solid front that goes round the
//! corners, a foot of three floors of limestone that fills the lot, and a hipped roof of copper with standing seams.
//! One shape, one street level. `Lot::under`: a wing of it, a plain block of the same floors under a flat roof.
use crate::curtain::{sheet, Front};
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot, Tray};
use std::f64::consts::FRAC_PI_2;

/// the lobby's height and every other floor's: a wing's are the same, so its floors go on in the tower's
const GH: f64 = 5.9;
const FL: f64 = 3.4;
/// floors of stone at the foot, the lobby with them: as many on every lot, so that a wing's cornice meets the tower's
const BASE: i32 = 3;
/// how far the foot stands inside its lot
const EDGE: f64 = 0.3;
/// the front of a balcony: from how far under its floor to how far over it, and how thick
const FRONT: V2 = [-0.32, 1.02];
const THICK: f64 = 0.18;
/// from one pier to the next, about; half as wide a pier is, and how far it stands out of the fronts
const BAY: f64 = 4.4;
const PIER: f64 = 0.55;
const PROUD: f64 = 0.40;

/// A block with round corners: the points of its corners and the walls between two flats, each with the way it looks. What stands
/// `w` metres out from it (below 0: in) has the same points.
struct Ring { v: Vec<[V2; 2]>, bay: Vec<[V2; 2]>, area: f64 }
fn p([q, o]: [V2; 2], w: f64) -> V2 { [q[0] + o[0] * w, q[1] + o[1] * w] }
impl Ring {
    /// `a`, `b`: half its sides; `r`: how round its corners are.
    fn new(m: &Mesh, a: f64, b: f64, r: f64) -> Ring {
        let turn = (r * FRAC_PI_2 / BAY).round().max(1.0) as usize;
        let k = turn * m.pick(if r > 3.4 { 5 } else { 4 }, 2, 1).max(if m.l == 2 && turn < 2 { 2 } else { 1 });
        let (mut v, mut bay) = (vec![], vec![]);
        for i in 0..4 {
            let c = [[-a + r, -b + r], [a - r, -b + r], [a - r, b - r], [-a + r, b - r]][i];
            let on = |t: f64| { let q = FRAC_PI_2 * (i as f64 + 2.0 + t); let o = [q.cos(), q.sin()]; [[c[0] + o[0] * r, c[1] + o[1] * r], o] };
            v.extend((0..=k).map(|j| on(j as f64 / k as f64)));
            bay.extend((0..=turn).map(|j| on(j as f64 / turn as f64)));
            // the straight wall from this corner to the next
            let long = 2.0 * if i % 2 == 0 { a - r } else { b - r };
            let n = (long / BAY).round() as usize;
            let (from, d) = (on(1.0), [[1.0, 0.0], [0.0, 1.0], [-1.0, 0.0], [0.0, -1.0]][i]);
            bay.extend((1..n).map(|j| { let u = long * j as f64 / n as f64; [[from[0][0] + d[0] * u, from[0][1] + d[1] * u], from[1]] }));
            if long < BAY * 0.5 { bay.pop(); }
        }
        // (the same at every level, however few points its corners have)
        Ring { v, bay, area: 4.0 * a * b - (4.0 - std::f64::consts::PI) * r * r }
    }
    fn at(&self, w: f64) -> Vec<V2> { let mut q: Vec<V2> = vec![]; for v in &self.v { let n = p(*v, w); if q.last().is_none_or(|l| (l[0] - n[0]).hypot(l[1] - n[1]) > 0.02) { q.push(n) } } q }
    fn walk(&self) -> impl Iterator<Item = ([V2; 2], [V2; 2])> + '_ { let n = self.v.len(); (0..n).map(move |i| (self.v[i], self.v[(i + 1) % n])).filter(|(a, b)| (a[0][0] - b[0][0]).hypot(a[0][1] - b[0][1]) > 0.05) }
    /// an upright face round it, `w` out; `inside`: seen from within
    fn face(&self, m: &mut Mesh, mat: &str, z: V2, w: f64, inside: bool) {
        for (a, b) in self.walk() { let (a, b) = if inside { (p(b, w), p(a, w)) } else { (p(a, w), p(b, w)) }; m.quad(mat, at(a, z[0]), at(b, z[0]), at(b, z[1]), at(a, z[1])) }
    }
    /// a level strip round it from `w0` out to `w1`
    fn strip(&self, m: &mut Mesh, mat: &str, z: f64, w0: f64, w1: f64, up: bool) {
        for (a, b) in self.walk() { let q = [at(p(a, w1), z), at(p(b, w1), z), at(p(b, w0), z), at(p(a, w0), z)]; if up { m.poly(mat, &q) } else { m.poly(mat, &[q[3], q[2], q[1], q[0]]) } }
    }
    fn lid(&self, m: &mut Mesh, mat: &str, z: f64, w: f64, up: bool) { let mut q: Vec<V3> = self.at(w).iter().map(|p| at(*p, z)).collect(); if !up { q.reverse() } m.poly(mat, &q) }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    for s in ["Band", "BandF"] { k.m.soft.push(s.into()) }
    let (x, y, n) = (lot.w / 2.0 - EDGE, lot.d / 2.0 - EDGE, (lot.floors as i32).max(1));
    let slim = lot.w.min(lot.d);
    // (the fronts of the tower stand `back` inside the foot; its corners turn round the same point, so that their bays meet)
    let back = if lot.under { PROUD + 0.05 } else { (slim * 0.05).clamp(1.0, 1.9) };
    let turn = if lot.under { (slim * 0.16).clamp(0.9, 2.6) } else { (slim * 0.09).clamp(2.2, 3.0) };
    let low = Ring::new(k.m, x, y, turn + back);
    let floors = BASE.min(n);
    foot(&mut k, &low, floors);
    k.info.area += low.area * floors as f64;
    let deep = (slim * 0.05).clamp(0.8, 1.5);
    let (a, b) = (x - back, y - back);
    if lot.under {
        let ring = Ring::new(k.m, a, b, turn);
        if n > floors { tier(&mut k, &ring, [floors, n], deep); k.info.area += ring.area * (n - floors) as f64; roof(&mut k, &ring, n) }
        let i = turn * 0.3 + 0.6;
        if a > i + 1.0 && b > i + 1.0 { let z = k.z(n) + 0.02; k.info.trays.push(Tray { x0: i - a, y0: i - b, x1: a - i, y1: b - i, z }) }
        return k.info;
    }
    // the tower, and one or two low parts of it that stand back at the top
    let step = (slim * 0.075).clamp(1.5, 3.0);
    let ups: &[i32] = if n < 34 { &[3] } else if n <= 60 || slim < 22.0 { &[4] } else { &[4, 3] };
    let mut f = floors;
    let (mut s, mut to) = (0.0, n - ups.iter().sum::<i32>());
    for u in ups.iter().chain([&0]) {
        let ring = Ring::new(k.m, a - s, b - s, turn);
        tier(&mut k, &ring, [f, to], if s > 0.0 { deep.min(0.9) } else { deep });
        k.info.area += ring.area * (to - f) as f64;
        roof(&mut k, &ring, to);
        f = to;
        to += u;
        s += step;
    }
    // (the drum under the roof: seven tenths as wide as what it stands on, and more)
    let on = a.min(b) - s + step;
    let s = s - step + (on * 0.2).clamp(1.3, 2.6);
    top(&mut k, [a - s, b - s], turn.min(2.4), f, slim);
    k.info
}

/// The foot: a limestone wall with the lobby's tall windows and two floors of wide ones over them, a cornice, and in the middle
/// of the main front an entrance of three bays, two floors high, in a frame of bronze.
fn foot(k: &mut Kit, r: &Ring, floors: i32) {
    k.foot(1);
    let (top, high) = (k.z(floors), GH - 0.95);
    let deep = k.m.pick(0.34, 0.34, 0.12);
    let lobby = Win { panes: Panes::Tee(3), deep, frame: "Metal", bar: 0.07, glass: "Lobby", ..WIN };
    let rooms = Win { panes: Panes::Leaves(3), glass: "Glass", ..lobby };
    let rows: Vec<V2> = std::iter::once([0.45, high]).chain(k.rows(1, floors, 0.75, 2.85)).collect();
    // the straight walls: the tower's own bays
    for s in sides(&r.at(0.0)) {
        if s.o[0].abs().min(s.o[1].abs()) > 0.01 || s.l < 1.2 { continue }
        let n = ((s.l / BAY).round() as usize).max(1);
        let each = s.l / n as f64;
        let cols: Vec<V2> = (0..n).map(|i| [each * i as f64 + PIER, each * (i + 1) as f64 - PIER]).collect();
        // (the bays the entrance takes, and how many floors of them)
        let way = if !s.main() { [0, 0] } else if n % 2 == 0 { [n / 2 - 1, n / 2 + 1] } else if n >= 3 && each * 3.0 < 15.5 { [n / 2 - 1, n / 2 + 2] } else { [n / 2, n / 2 + 1] };
        for (j, q) in rows.iter().enumerate() {
            let z = [if j == 0 { 0.0 } else { k.z(j as i32) }, k.z(j as i32 + 1)];
            let win = if j == 0 { &lobby } else { &rooms };
            let skip = if j < 2 { way } else { [0, 0] };
            for part in [[0, skip[0]], [skip[1], n]] {
                if part[1] <= part[0] { continue }
                let u = [each * part[0] as f64, each * part[1] as f64];
                k.windows(&s, &Grid { mat: "Stone", u, z, cols: &cols[part[0]..part[1]], rows: &[*q], win, ..GRID });
            }
        }
        // the course over the lobby stops at the entrance
        for part in [[0, way[0]], [way[1], n]] { if floors > 1 && part[1] > part[0] { course(k, |z, w| [s.at(each * part[0] as f64, w, z), s.at(each * part[1] as f64, w, z)]) } }
        if s.main() { entrance(k, &s, [each * way[0] as f64, each * way[1] as f64], floors.min(2)) }
        // the piers between the bays stand a little out of the wall
        if k.m.mid() { for i in (0..=n).filter(|i| *i <= way[0] || *i >= way[1]) { let c = each * i as f64; k.bx(&s, "Stone", [c - PIER + 0.08, c + PIER - 0.08], [0.0, 0.14], [0.0, top - 0.5], "kbt") } }
    }
    // the corners: a bent window on every floor
    let n = r.v.len() / 4;
    for v in r.v.chunks(n) {
        for (i, w) in v.windows(2).enumerate() {
            let quad = |m: &mut Mesh, mat: &str, z: V2, o: f64| m.quad(mat, at(p(w[0], o), z[0]), at(p(w[1], o), z[0]), at(p(w[1], o), z[1]), at(p(w[0], o), z[1]));
            let level = |m: &mut Mesh, z: f64, up: bool| { let q = [at(p(w[0], 0.0), z), at(p(w[1], 0.0), z), at(p(w[1], -deep), z), at(p(w[0], -deep), z)]; if up { m.poly("Stone", &q) } else { m.poly("Stone", &[q[3], q[2], q[1], q[0]]) } };
            let mut y = 0.0;
            for (j, q) in rows.iter().enumerate() {
                quad(k.m, "Stone", [y, q[0]], 0.0);
                quad(k.m, if j == 0 { "Lobby" } else { "Glass" }, *q, -deep);
                y = q[1];
                if !k.m.mid() { continue }
                level(k.m, q[0], true);
                level(k.m, q[1], false);
                if !k.m.near() { continue }
                for z in [[q[0], q[0] + 0.07], [q[1] - 0.07, q[1]]] { quad(k.m, "Metal", z, 0.03 - deep) }
                if i > 0 { let s = Side { a: p(w[0], -deep), d: [-w[0][1][1], w[0][1][0]], o: w[0][1], l: 1.0, e: [0.0; 2] }; k.bx(&s, "Metal", [-0.035, 0.035], [0.0, 0.06], *q, "kbt") }
            }
            quad(k.m, "Stone", [y, top], 0.0);
            if floors > 1 { course(k, |z, o| [at(p(w[0], o), z), at(p(w[1], o), z)]) }
        }
        // (its two ends stand behind the piers of the straight walls)
        for (e, right) in [(v[0], true), (v[n - 1], false)] {
            let s = Side { a: p(e, 0.0), d: [-e[1][1], e[1][0]], o: e[1], l: 1.0, e: [0.0; 2] };
            let u = if right { [0.0, PIER * 0.8] } else { [-PIER * 0.8, 0.0] };
            if k.m.mid() { k.bx(&s, "Stone", u, [-deep - 0.1, 0.0], [0.0, top], "kbt"); continue }
            let (a, b) = if right { (p(e, 0.02), p(e, -deep - 0.1)) } else { (p(e, -deep - 0.1), p(e, 0.02)) };
            k.m.quad("Stone", at(a, 0.0), at(b, 0.0), at(b, top), at(a, top));
        }
    }
    // the cornice, and the edge of its roof
    for (z, h, w) in [(top - 0.50, 0.24, 0.20), (top - 0.26, 0.36, 0.42)] {
        r.face(k.m, "Stone", [z, z + h], w, false);
        r.strip(k.m, "Stone", z + h, 0.0, w, true);
        if k.m.mid() { r.strip(k.m, "Stone", z, 0.0, w, false) }
    }
    r.face(k.m, "Stone", [top, top + 0.95], 0.02, false);
    r.face(k.m, "Stone", [top, top + 0.95], -0.30, true);
    r.strip(k.m, "Stone", top + 0.95, -0.30, 0.02, true);
    r.lid(k.m, "Paving", top, -0.2, true);
}
/// The course over the lobby along a piece of wall: `on` gives its two ends at a height and so far out.
fn course(k: &mut Kit, on: impl Fn(f64, f64) -> [V3; 2]) {
    let (a, b, w) = (GH - 0.30, GH + 0.02, 0.20);
    let mut quad = |p: [V3; 2], q: [V3; 2]| k.m.quad("Stone", p[0], p[1], q[1], q[0]);
    quad(on(a, w), on(b, w));
    quad(on(b, w), on(b, 0.0));
    quad(on(a, 0.0), on(a, w));
}
/// The way in: `u` along the main front, `floors` high. Three bays of glass between posts of bronze, doors in all three
/// and a flat hood over them.
fn entrance(k: &mut Kit, s: &Side, u: V2, floors: i32) {
    let head = if floors < 2 { GH - 0.95 } else { GH + 2.85 };
    let top = k.z(floors);
    let (a, b) = (u[0] + PIER, u[1] - PIER);
    let far = k.m.l == 2;
    let back = if far { -0.12 } else { -0.55 };
    k.panel(s, "Stone", u, [0.0, top], 0.0, &[hole([a, b], 0.0, head)]);
    k.pane(s, "Lobby", if far { [a - 0.2, b + 0.2] } else { [a, b] }, [-0.02, head], back, 0.0);
    if !k.m.mid() { let c = s.p((a + b) / 2.0, 0.0); k.info.doors.push(c); k.bx(s, "Bronze", [a, b], [0.0, 0.3], [head - 0.7, head], "k"); return }
    k.cheeks(s, "Bronze", [a, b], [back, 0.0], [0.0, head]);
    k.strip(s, "Bronze", Some([a, b]), back, 0.0, head, false);
    // the frame, that stands out of the stone, and two posts
    let (t, o) = (0.34, 0.22);
    for x in [[a - 0.04, a + t], [b - t, b + 0.04]] { k.bx(s, "Bronze", x, [back, o], [0.0, head], "kbt") }
    k.bx(s, "Bronze", [a - 0.04, b + 0.04], [back, o], [head - 0.55, head + 0.04], "k");
    let n = if b - a > 5.4 { 3 } else { 1 };
    let each = (b - a) / n as f64;
    for i in 1..n { let c = a + each * i as f64; k.bx(s, "Bronze", [c - 0.17, c + 0.17], [back, o - 0.08], [0.0, head - 0.5], "kbt") }
    let door = 2.75;
    // (a beam at the floor over the lobby)
    if floors > 1 { k.bx(s, "Bronze", [a, b], [back, back + 0.16], [GH - 0.35, GH + 0.10], "k") }
    for i in 0..n {
        let c = a + each * (i as f64 + 0.5);
        let half = (each / 2.0 - 0.45).min(1.15);
        k.bx(s, "Bronze", [c - half - 0.12, c + half + 0.12], [back, back + 0.12], [door, door + 0.18], "k");
        // the middle one first: it is the house's own
        if k.m.near() { for x in [-1.0, 1.0] { let x = c + x * (half + 0.06); k.bx(s, "Bronze", [x - 0.05, x + 0.05], [back, back + 0.10], [0.0, head - 0.5], "kbt") } }
    }
    for i in if n == 3 { vec![1, 0, 2] } else { vec![0] } { let c = a + each * (i as f64 + 0.5); let half = (each / 2.0 - 0.45).min(1.15); k.door(s, [c - half, c + half], 0.0, door, back + 0.10, "Bronze", "Lobby", 2) }
    k.marquee(s, [a + t, b - t], 0.0, 3.25, 1.5, 0.36, "Bronze");
}

/// Floors `f0` to `f1` of a block: piers of brick the whole height, on every floor a solid front between them, and `deep` behind
/// that the windows.
fn tier(k: &mut Kit, r: &Ring, [f0, f1]: [i32; 2], deep: f64) {
    if f1 <= f0 { return }
    let (z0, z1) = (k.z(f0) - 0.02, k.z(f1) + FRONT[0]);
    // (from afar the windows stand near the fronts, or one would look past those into the air)
    let back = if k.m.l == 2 { -0.08 } else { -deep };
    let (band, wall) = if k.m.l == 2 { ("BandF", "WallF") } else { ("Band", "Wall") };
    // the windows
    let ring = r.at(back);
    let mut first = 0;
    let fs: Vec<Front> = sides(&ring).iter().map(|s| { let n = (s.l / 1.5).round().max(1.0) as usize; first += n; Front { s: *s, n, first: first - n } }).collect();
    for f in &fs {
        if k.m.near() { for i in f0..f1 { let (z, v) = (k.z(i), i as f64 * 3.55); sheet(k, f, "Glass", [0, f.n], [z, z + FL + FRONT[0]], [v + 0.8, v + 3.46], 0.0) } }
        else { sheet(k, f, "Glass", [0, f.n], [z0, z1], [f0 as f64 * 3.55, f1 as f64 * 3.55], 0.0) }
    }
    // the piers, and behind each the wall between two flats (one at the start of a corner reaches back to where that has turned to)
    for b in &r.bay {
        let s = Side { a: p(*b, 0.0), d: [-b[1][1], b[1][0]], o: b[1], l: 1.0, e: [0.0; 2] };
        k.bx(&s, wall, [-PIER, PIER], [-0.35, PROUD], [z0, z1 + 0.1], if k.m.near() { "bt" } else { "kbt" });
        if k.m.mid() { k.bx(&s, "Wall", [-0.13, 0.13], [back, -THICK], [z0, z1], "kbt"); k.quad(&s, "Wall", [-PIER, PIER], [z0, z1], back + 0.05); continue }
        // (from afar what one sees of that wall past the pier; at a corner only on the straight side)
        let n = r.v.len() / 4;
        let ends = |i: usize| r.v.chunks(n).any(|v| (v[i][0][0] - b[0][0]).hypot(v[i][0][1] - b[0][1]) < 0.05);
        for (u, on) in [([-1.05, -PIER], !ends(n - 1)), ([PIER, 1.05], !ends(0))] { if on { k.quad(&s, wall, u, [z0, z1], back + 0.03) } }
    }
    if k.m.mid() { for f in &fs { for i in 0..f.n { if f.n > 1 && i > 0 || f.n == 1 { let (u, h) = (f.u(i), k.m.pick(0.04, 0.06, 0.0)); k.quad(&f.s, "Metal", [u - h, u + h], [z0, z1], 0.03) } } } }
    // the fronts
    for f in f0..f1 {
        let z = k.z(f);
        r.face(k.m, band, [if f == f0 { z } else { z + FRONT[0] }, z + FRONT[1]], 0.0, false);
        if k.m.l == 2 { continue }
        r.strip(k.m, "Floor", z, back, 0.0, true);
        r.strip(k.m, "Cap", z + FRONT[1], -THICK, 0.0, true);
        if k.m.near() { if f > f0 { r.strip(k.m, "Soffit", z + FRONT[0], back, 0.0, false) } r.face(k.m, "Cap", [z + FRONT[1] - 0.14, z + FRONT[1]], 0.02, false) }
    }
}
/// The roof over floor `f`: the piers end under a course of stone, over it a low wall of brick with a coping, and paving.
fn roof(k: &mut Kit, r: &Ring, f: i32) {
    let z = k.z(f);
    let (a, c, b, w) = (z + FRONT[0], z + 0.30, z + 1.15, PROUD + 0.08);
    r.face(k.m, "Stone", [a, c], w + 0.10, false);
    r.strip(k.m, "Stone", c, w - 0.1, w + 0.10, true);
    r.face(k.m, "Wall", [c, b - 0.18], w - 0.08, false);
    r.face(k.m, "Stone", [b - 0.18, b], w, false);
    r.strip(k.m, "Stone", b, -0.05, w, true);
    r.face(k.m, "Wall", [z, b], -0.05, true);
    if k.m.mid() { r.strip(k.m, "Soffit", a, -0.8, w + 0.10, false) }
    r.lid(k.m, "Paving", z, 0.0, true);
}
/// The top: a high floor of the same brick with tall louvred openings between its piers, a cornice, and a hipped roof of copper
/// with standing seams; on a long tower it has a ridge as long as that. `half`: half its sides, `turn`: how round its corners are.
fn top(k: &mut Kit, half: V2, turn: f64, f: i32, slim: f64) {
    let r = &Ring::new(k.m, half[0], half[1], turn);
    let z = k.z(f);
    k.info.eaves = z;
    let h = (slim * 0.15).clamp(3.4, 5.6);
    let (low, high) = (z + 1.3, z + h - 0.7);
    r.face(k.m, "Slot", [z, z + h], -0.35, false);
    r.face(k.m, "Wall", [z, low], 0.0, false);
    r.strip(k.m, "Stone", low, -0.35, 0.0, true);
    for b in &r.bay {
        let s = Side { a: p(*b, -0.35), d: [-b[1][1], b[1][0]], o: b[1], l: 1.0, e: [0.0; 2] };
        k.bx(&s, "Wall", [-PIER, PIER], [0.0, 0.50], [z, high], "kbt");
    }
    // (the louvres)
    if k.m.near() { let n = ((high - low) / 0.4).round() as i32; for i in 0..n { let y = low + (high - low) * (i as f64 + 0.2) / n as f64; r.face(k.m, "Metal", [y, y + 0.2], -0.28, false) } }
    // the cornice
    r.face(k.m, "Wall", [high, z + h], 0.12, false);
    if k.m.mid() { r.strip(k.m, "Soffit", high, -0.35, 0.12, false) }
    let (e, over) = (z + h, 0.62);
    r.face(k.m, "Stone", [e - 0.30, e + 0.25], over - 0.12, false);
    if k.m.mid() { r.strip(k.m, "Stone", e - 0.30, 0.10, over - 0.12, false) }
    r.face(k.m, "Dome", [e + 0.25, e + 0.55], over, false);
    if k.m.mid() { r.strip(k.m, "Dome", e + 0.25, 0.4, over, false) }
    // the roof: every point of its edge climbs to the nearest one of the ridge
    let (e, least) = (e + 0.55, half[0].min(half[1]));
    let up = (slim * 0.30).min(k.z(f) * 0.13).max(3.0);
    let ridge = [half[0] - least, half[1] - least];
    let tip = |q: V2| [q[0].clamp(-ridge[0], ridge[0]), q[1].clamp(-ridge[1], ridge[1])];
    for (a, b) in r.walk().collect::<Vec<_>>() {
        let (a, b) = (p(a, over), p(b, over));
        let (c, d) = (tip(a), tip(b));
        let mut q = vec![at(a, e), at(b, e), at(d, e + up), at(c, e + up)];
        q.dedup_by(|a, b| { let d = sub(*a, *b); dot(d, d) < 1e-6 });
        if q.len() > 2 { k.m.poly("Dome", &q) }
    }
    // its seams, and the rolls along its hips and its ridge
    let run = least + over;
    for s in sides(&r.at(over)) {
        if s.o[0].abs().min(s.o[1].abs()) > 0.01 || s.l < 1.5 { continue }
        let mid = if s.o[1].abs() > 0.5 { ridge[0] } else { ridge[1] };
        let c = s.l / 2.0;
        let n = (s.l / 1.5).round().max(2.0) as usize;
        let slope = (run * run + up * up).sqrt();
        let az = norm([-s.o[0] * run, -s.o[1] * run, up]);
        let ax = [s.d[0], s.d[1], 0.0];
        for j in 0..=n {
            let u = s.l * j as f64 / n as f64;
            let off = (u - c).abs();
            // (how far up it meets the hip)
            let t = if off <= mid { 1.0 } else { ((c - off) / (c - mid)).clamp(0.0, 1.0) };
            if j == 0 || j == n || t < 0.04 { continue }
            if k.m.near() { k.m.obox("Seam", s.at(u, 0.0, e), ax, cross(az, ax), az, 0.09, 0.22, slope * t, "tb") }
            else if k.m.l == 1 { let g = |v: f64, t: f64| add(s.at(v, 0.0, e), add(mul(az, slope * t), mul(cross(ax, az), 0.04))); let q = [g(u - 0.09, 0.0), g(u + 0.09, 0.0), g(u + 0.09, t), g(u - 0.09, t)]; k.m.poly("Seam", &q) }
        }
        // the two hips it ends at
        if k.m.mid() { for u in [0.0, s.l] {
            let a = s.at(u, 0.0, e);
            let b = at(tip([a[0], a[1]]), e + up);
            k.beam(a, b, 0.26, "Seam");
        } }
    }
    if ridge[0].max(ridge[1]) > 0.5 { k.beam(at([-ridge[0], -ridge[1]], e + up - 0.12), at(ridge, e + up - 0.12), k.m.pick(0.4, 0.4, 0.6), "Seam") }
    // a small finial in the middle
    let g = (slim * 0.013).clamp(0.24, 0.5);
    let n = k.m.pick(10, 6, 4);
    let y = e + up - 0.25;
    for (r0, r1, a, b) in [(2.2, 1.5, 0.0, 1.6), (0.9, 0.9, 1.6, 2.6), (1.0, 1.7, 2.6, 3.7), (1.7, 0.7, 3.7, 4.9), (0.55, 0.12, 4.9, 10.0)] {
        let (lo, hi) = (ngon(0.0, 0.0, g * r0, n, 0.5), ngon(0.0, 0.0, g * r1, n, 0.5));
        k.m.loft("Brass", &lo, &hi, y + g * a, y + g * b);
    }
}
