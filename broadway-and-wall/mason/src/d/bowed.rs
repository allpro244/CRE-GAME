//! RIDGEWOOD FLATS, after the model houses of Ridgewood, Queens, 1910: a row of yellow brick with two round bows to a house
//! and a stoop between them, bands and diamonds of orange-brown brick, a pressed metal cornice that bends round every bow.
//! Shapes: pairs of bows; flat fronts in patterned brick under stepped gables; one broad bow to a house and a round corner.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot, Tray};

const GH: f64 = 4.2;
const FL: f64 = 3.3;
/// a window from the floor: its sill and its head
const SILL: f64 = 0.80;
const HEAD: f64 = 2.72;
/// the street walls stand so far inside the lot, a bow so far out of them; it begins so far from its house's edge
const IN: f64 = 1.0;
const BOW: f64 = 0.85;
const GAP: f64 = 0.36;
/// the brick between two windows of a bow, as a share of its curve
const PIER: f64 = 0.085;
/// how high a door at the head of a stoop is
const UP: f64 = 0.95;

/// What a wall of the outline is: a back, brick between two bows, the wall with a door (its middle), a face of a bow with a
/// window in it (its middle one or not), the pier beside that.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Bit { Back, Plain, Door(f64), Light(bool), Pier }

/// The houses along a wall `l` long: how many, where the bows of one are, and the middle of its door.
fn houses(l: f64, broad: bool) -> (usize, Vec<V2>, f64) {
    let n = round_even(l / if broad { 6.2 } else { 8.0 }).max(1.0) as usize;
    let one = l / n as f64;
    if !broad && one > 6.6 { let b = cl(one * 0.345, 2.2, 3.1); return (n, vec![[GAP, GAP + b], [one - GAP - b, one - GAP]], one / 2.0) }
    let b = cl(one - 2.2, 1.9, 3.8);
    (n, vec![[GAP, GAP + b]], (GAP + b + one) / 2.0)
}
/// Where the faces of a bow meet, 0 to 1 along it: `n` windows with a pier between two of them.
fn cuts(n: usize, pier: f64) -> Vec<f64> {
    let one = (1.0 - pier * (n - 1) as f64) / n as f64;
    (0..n).flat_map(|i| { let a = i as f64 * (one + pier); if pier > 0.0 && i + 1 < n { vec![a, a + one] } else { vec![a] } }).chain([1.0]).collect()
}
fn curve(c: V2, r: f64, a: V2, cuts: &[f64]) -> Vec<V2> { cuts.iter().map(|t| { let q = a[0] + (a[1] - a[0]) * t; [c[0] + r * q.cos(), c[1] + r * q.sin()] }).collect() }
/// The round corner: its middle, its radius, where it begins and ends (as angles), and what it takes of each wall.
struct Round { c: V2, r: f64, a: V2, wide: f64 }
fn round(b: [f64; 4], slim: f64) -> Round {
    let r = cl(slim * 0.17, 1.7, 2.7);
    let (i, h) = (r - BOW, (r * r - (r - BOW) * (r - BOW)).sqrt());
    Round { c: [b[2] - i, b[1] + i], r, a: [(-i).atan2(-h), h.atan2(i)], wide: i + h }
}
/// The outline with its bows, and what each of its walls is.
fn outline(b: [f64; 4], broad: bool, corner: Option<&Round>, near: bool) -> (Vec<V2>, Vec<Bit>) {
    let (mut p, mut kind) = (vec![], vec![]);
    let arc = |p: &mut Vec<V2>, kind: &mut Vec<Bit>, q: Vec<V2>| { let n = q.len() - 1; p.extend(q); kind.extend((0..n).map(|i| if !near || i % 2 == 0 { Bit::Light(if near { i % 4 == 2 } else { i % 2 == 1 }) } else { Bit::Pier })) };
    for s in sides(&rect(b[0], b[1], b[2], b[3])) {
        if !s.street() { p.push(s.a); kind.push(Bit::Back); continue }
        let take = corner.map_or(0.0, |c| c.wide);
        let (from, l) = (if s.main() { 0.0 } else { take }, s.l - take);
        // (a wall too short for a bow beside the round corner has its door all the same)
        let start = if l > 4.2 || l < 1.9 { Bit::Plain } else { Bit::Door(l / 2.0) };
        if s.main() || corner.is_none() { p.push(s.a) }
        kind.push(start);
        let (n, bows, door) = if l > 4.2 { houses(l, broad) } else { (0, vec![], 0.0) };
        let one = l / n.max(1) as f64;
        for h in 0..n { for (i, w) in bows.iter().enumerate() {
            let (half, u) = ((w[1] - w[0]) / 2.0, from + one * h as f64 + w[0]);
            let r = (half * half + BOW * BOW) / (2.0 * BOW);
            let t = (half / r).min(1.0).asin();
            arc(&mut p, &mut kind, curve(s.p(u + half, BOW - r), r, [s.face() - t, s.face() + t], &cuts(3, if near { PIER } else { 0.0 })));
            kind.push(if i == 0 { Bit::Door(from + one * h as f64 + door - (u + 2.0 * half)) } else { Bit::Plain });
        } }
        // (the end of this wall is where the corner's curve begins, and the end of the curve begins the next wall)
        if let (Some(c), true) = (corner, s.main()) { arc(&mut p, &mut kind, curve(c.c, c.r, c.a, &cuts(6, if near { PIER / 2.0 } else { 0.0 }))) }
    }
    (p, kind)
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (hw, hd, n) = (lot.w / 2.0, lot.d / 2.0, lot.floors as i32);
    let flat = lot.shape == 2;
    // a very long row has bows of three faces and a plainer cornice, as every row has further off
    if lot.w + lot.d > 110.0 { k.lean = k.lean.max(1) }
    let fine = k.m.near() && k.lean == 0;
    let i = if flat && lot.ground != 1 { 0.45 } else { IN };
    let b = [-hw + 0.2, -hd + i, hw - i, hd - 0.2];
    let corner = (lot.shape == 3).then(|| round(b, lot.w.min(lot.d)));
    let (ring, kind) = if flat { (rect(b[0], b[1], b[2], b[3]), vec![Bit::Plain, Bit::Plain, Bit::Back, Bit::Back]) } else { outline(b, lot.shape == 3, corner.as_ref(), fine) };
    let ss = sides(&ring);
    let street: Vec<Side> = ss.iter().zip(&kind).filter(|s| *s.1 != Bit::Back).map(|s| *s.0).collect();
    let roof = k.z(n);
    // (the walls go on behind the cornice)
    let high = if fine || flat { roof } else { roof + 0.32 };
    let win = Win { sill: "Stone", over: Over::Lintel("Stone", 0.22), deep: 0.16, ..WIN };
    let z = if lot.ground == 2 { shops(&mut k, b, if flat { 0.0 } else { BOW + 0.05 }) } else { 0.0 };
    // the walls, from the pavement (or the roof of the shops) to the cornice
    let up = k.rows(1, n, SILL, HEAD);
    let mut rows = up.clone();
    if z == 0.0 { rows.insert(0, if lot.ground == 1 { [UP + 0.72, UP + 2.62] } else { [1.0, 3.1] }) }
    for s in ss.iter().filter(|s| !s.street()) {
        k.grid(s, &Grid { mat: "Rear", u: s.span(0.0), z: [z, high], cols: &spread(s.l, 0.9, if k.lean > 0 { 3.6 } else { 2.9 }, 1.25), rows: &rows, win: &Win { over: Over::None, ..win }, ..GRID });
        if k.m.mid() { for r in &rows { k.quad(s, "Band", s.span(0.015), [r[1], r[1] + 0.22], 0.015) } }
    }
    let mut low: Vec<Side> = vec![];
    let mut doors: Vec<(Side, f64)> = vec![];
    if flat { for s in &street { flats(&mut k, s, z, roof, &rows, &win, lot.ground, &mut low, &mut doors) } }
    else { for (s, b) in ss.iter().zip(&kind) {
        let u = s.span(0.0);
        match *b {
            Bit::Back => continue,
            Bit::Light(_) => {
                let e = if fine { 0.12 } else { 0.12 + s.l * PIER * 0.68 };
                wall(&mut k, s, z, high, &[[e, s.l - e]], &rows, &win);
                if lot.ground == 3 { stripes(&mut k, s, u, 0.0, &[[e, s.l - e]], rows[0]) }
            }
            Bit::Door(c) => {
                let z1 = if z == 0.0 { doors.push((*s, c)); low.extend([s.part(0.0, c - 0.84), s.part(c + 0.84, s.l)]); door(&mut k, s, c, lot.ground); GH } else { z };
                wall(&mut k, s, z1, high, &[[c - 0.55, c + 0.55]], &up, &win);
                continue;
            }
            _ => { k.quad(s, if k.m.l == 2 { "Far" } else { "Wall" }, u, [z, high], 0.0); if lot.ground == 3 { stripes(&mut k, s, u, 0.0, &[], [0.0; 2]) } }
        }
        low.push(*s);
    } }
    // (the plinth goes round the backs too: nobody looks behind its ends)
    if z == 0.0 { low.extend(ss.iter().filter(|s| !s.street())); foot(&mut k, &low, lot.ground); if lot.ground == 1 { fence(&mut k, b, &doors) } }
    // bands of darker brick at the heads of the windows and at their sills, all round the bows
    if k.m.mid() {
        if !flat { for f in 1..n { let y = k.z(f); band(&mut k, &street, y + SILL - 0.32, 0.18); band(&mut k, &street, y + HEAD, 0.22) }
        for (s, b) in ss.iter().zip(&kind) { let (c, r) = match *b { Bit::Light(true) => (s.l / 2.0, 0.27), Bit::Door(c) => (c, 0.42), _ => continue }; for f in 1..n { let y = k.z(f) - 0.02; diamond(&mut k, s, "Band", [c, y], [r, 0.31], 0.015) } } }
    }
    let top = if flat { gables(&mut k, &ss, roof) } else { let t = crown(&mut k, &ss, &kind, roof, fine); leaders(&mut k, &ss, &kind, t); t };
    if fine || flat { k.roof(&ring, roof, if flat { top - roof } else { top - roof - 0.13 }, "Wall", if flat { "Stone" } else { "Metal" }, "Roof", true) } else { deck(&mut k, &ring, roof, top) }
    k.area(&ring, n);
    let mut t = Tray { x0: b[0] + 0.5, y0: b[1] + 0.5, x1: b[2] - 0.5, y1: b[3] - 0.5, z: roof + 0.02 };
    if let Some(c) = &corner { cap(&mut k, c, roof, top); let i = 2.0 * c.r - BOW + 0.2; if lot.w > lot.d { t.x1 = b[2] - i } else { t.y0 = b[1] + i } }
    k.info.trays.push(t);
    k.info
}
/// The roof and its cornice as one sees them further off: a frieze, a face, one broad top, the back of the parapet.
fn deck(k: &mut Kit, ring: &[V2], z: f64, top: f64) {
    let p: Vec<V3> = ring.iter().map(|q| at(*q, z)).collect();
    k.m.poly_uv("Roof", &p, ring, [0.0; 2]);
    let (low, out) = (0.08, 0.66);
    for s in sides(ring) {
        let a = s.span(-0.39);
        // (from afar the frieze and the face are one)
        let y = if k.m.mid() { top - 0.38 } else { top - 0.66 };
        k.quad(&s, "Metal", s.span(out), [y, top], out);
        if k.m.mid() { k.quad(&s, "Metal", s.span(low), [z + 0.30, y], low); k.strip(&s, "Metal", None, low, out, y, false) }
        k.strip(&s, "Metal", None, -0.39, out, top, true);
        k.m.quad("Wall", s.at(a[1], -0.39, z), s.at(a[0], -0.39, z), s.at(a[0], -0.39, top), s.at(a[1], -0.39, top));
    }
}
/// A wall with windows. From afar the windows lie on it, and it has the colour of the brick, the bands and the stones together.
fn wall(k: &mut Kit, s: &Side, z0: f64, z1: f64, cols: &[V2], rows: &[V2], win: &Win) {
    if k.m.near() {
        k.grid(s, &Grid { u: s.span(0.0), z: [z0, z1], cols, rows, win: &Win { sill: "", over: Over::None, ..*win }, ..GRID });
        // (high up and on a very long row the stones go without their ends)
        for r in rows { let skip = if k.lean > 0 || r[0] > 7.0 { ["kblr", "kblrt"] } else { ["k", "k"] }; for c in cols { k.bx(s, "Stone", [c[0] - 0.08, c[1] + 0.08], [0.0, 0.07], [r[0] - 0.13, r[0]], skip[0]); k.bx(s, "Stone", [c[0] - 0.12, c[1] + 0.12], [0.0, 0.05], [r[1], r[1] + 0.22], skip[1]) } }
        return;
    }
    if k.m.l < 2 { k.grid(s, &Grid { u: s.span(0.0), z: [z0, z1], cols, rows, win, ..GRID }); return }
    k.quad(s, "Far", s.span(0.0), [z0, z1], 0.0);
    for r in rows { for c in cols { k.pane(s, "Glass", [c[0] + 0.05, c[1] - 0.05], [r[0] + 0.05, r[1] - 0.05], 0.02, 0.0) } }
}
/// The ground floor of the houses with their doors at the pavement: bands of darker brick, left out at the window.
fn stripes(k: &mut Kit, s: &Side, u: V2, w: f64, cols: &[V2], win: V2) {
    if !k.m.mid() { return }
    for i in 0..6 {
        let z = [0.94 + 0.52 * i as f64, 1.16 + 0.52 * i as f64];
        let mut x = u[0];
        if z[1] > win[0] && z[0] < win[1] { for c in cols { k.quad(s, "Band", [x, c[0]], z, w + 0.012); x = c[1] } }
        k.quad(s, "Band", [x, u[1]], z, w + 0.012);
    }
}
fn band(k: &mut Kit, ss: &[Side], z: f64, h: f64) { for s in ss { k.quad(s, "Band", s.span(0.015), [z, z + h], 0.015) } }
fn diamond(k: &mut Kit, s: &Side, mat: &str, c: V2, r: V2, w: f64) {
    let q = [s.at(c[0] - r[0], w, c[1]), s.at(c[0], w, c[1] - r[1]), s.at(c[0] + r[0], w, c[1]), s.at(c[0], w, c[1] + r[1])];
    k.m.poly(mat, &q)
}
/// A flat front: to each house two sunk panels with a pair of windows, and the wall with the door between them.
struct Flat { one: f64, n: usize, /** the sunk panels of a house */ sunk: [V2; 2], /** half the wall with the door */ half: f64 }
fn flat(l: f64) -> Flat {
    let n = round_even(l / 8.0).max(1.0) as usize;
    let one = l / n as f64;
    let half = cl(one * 0.13, 0.86, 1.1);
    Flat { one, n, sunk: [[0.34, one / 2.0 - half], [one / 2.0 + half, one - 0.34]], half }
}
/// the windows of a sunk panel: two, or one where there is no room
fn pair(u: V2) -> Vec<V2> { let w = u[1] - u[0]; if w < 1.9 { vec![[u[0] + w / 2.0 - 0.55, u[0] + w / 2.0 + 0.55]] } else { split(&[[u[0] + 0.2, u[1] - 0.2]], 2, 0.30) } }
#[allow(clippy::too_many_arguments)]
fn flats(k: &mut Kit, s: &Side, z: f64, roof: f64, rows: &[V2], win: &Win, ground: u8, low: &mut Vec<Side>, doors: &mut Vec<(Side, f64)>) {
    let f = flat(s.l);
    let c = f.one / 2.0;
    let up: Vec<V2> = rows.iter().copied().filter(|r| r[0] > GH).collect();
    if k.m.l == 2 {
        let all: Vec<V2> = (0..f.n).flat_map(|h| f.sunk.iter().flat_map(|u| pair(*u)).map(move |u| [u[0] + f.one * h as f64, u[1] + f.one * h as f64])).collect();
        wall(k, s, z, roof, &all, rows, win);
        for h in 0..f.n { let m = f.one * (h as f64 + 0.5); for r in &up { k.pane(s, "Glass", [m - 0.5, m + 0.5], [r[0] + 0.05, r[1] - 0.05], 0.03, 0.0) } }
    }
    let (foot, end) = (if z > 0.0 { z } else if ground == 1 { UP + 0.14 } else { 0.74 }, roof - 0.32);
    for h in 0..f.n {
        let p = s.part(f.one * h as f64, f.one * (h + 1) as f64);
        let bay = p.part(c - f.half, c + f.half);
        if z == 0.0 { doors.push((bay, f.half)); low.extend([p.part(0.0, c - 0.84), p.part(c + 0.84, f.one)]); door(k, &bay, f.half, ground) }
        if k.m.l == 2 { continue }
        wall(k, &bay, if z == 0.0 { GH } else { z }, roof, &[[f.half - 0.55, f.half + 0.55]], &up, win);
        for u in [[p.u0(0.0), f.sunk[0][0]], [f.sunk[1][1], f.one]] { k.quad(&p, "Wall", u, [z, roof], 0.0); if ground == 3 { stripes(k, &p, u, 0.0, &[], [0.0; 2]) } }
        for r in &up { for u in [[0.0, f.sunk[0][0]], [f.sunk[0][1], f.sunk[1][0]], [f.sunk[1][1], f.one]] { k.quad(&p, "Band", u, [r[1], r[1] + 0.22], 0.015) } }
        for u in f.sunk {
            let d = -0.22;
            k.grid(&p, &Grid { u, z: [foot, end], w: d, cols: &pair(u), rows, win, ..GRID });
            k.quad(&p, "Wall", u, [z, foot], 0.0);
            k.quad(&p, "Wall", u, [end, roof], 0.0);
            let q = |u: f64, w: f64, z: f64| p.at(u, w, z);
            k.m.quad("Wall", q(u[0], 0.0, foot), q(u[0], d, foot), q(u[0], d, end), q(u[0], 0.0, end));
            k.m.quad("Wall", q(u[1], d, foot), q(u[1], 0.0, foot), q(u[1], 0.0, end), q(u[1], d, end));
            k.m.quad("Wall", q(u[0], d, end), q(u[1], d, end), q(u[1], 0.0, end), q(u[0], 0.0, end));
            k.strip(&p, "Stone", Some(u), d, 0.0, foot, true);
            if ground == 3 { stripes(k, &p, u, d, &pair(u), rows[0]) }
            // under each pair a chain of diamonds between two bands
            for r in &up {
                let y = r[0] - 0.82;
                for (b, h) in [(r[0] - 0.30, 0.16), (r[0] - 1.36, 0.16), (r[1], 0.22)] { k.quad(&p, "Band", u, [b, b + h], d + 0.015) }
                let m = (u[0] + u[1]) / 2.0;
                let w = (u[1] - u[0]) / 6.0;
                for i in [-1.0, 0.0, 1.0] { diamond(k, &p, "Band", [m + 2.0 * w * i, y], [w * 0.86, 0.38], d + 0.015) }
            }
        }
        for r in &up { diamond(k, &bay, "Band", [f.half, r[0] - 0.82], [0.40, 0.38], 0.015) }
    }
}
/// A gable in steps on a parapet, each step so wide on both sides of `c` and so high, with a stone on it.
fn gable(k: &mut Kit, s: &Side, c: f64, z: f64, steps: &[V2]) {
    let mut y = z;
    for [half, high] in steps {
        k.bx(s, "Wall", [c - half, c + half], [-0.34, 0.0], [y, y + high], "b");
        y += high;
        k.bx(s, "Stone", [c - half - 0.06, c + half + 0.06], [-0.40, 0.06], [y, y + 0.12], "");
    }
}
/// The parapet of the flat fronts: a stone course, and over each house a gable with a diamond in it.
fn gables(k: &mut Kit, ss: &[Side], z: f64) -> f64 {
    let t = k.steps(ss, "Stone", z - 0.02, 0.0, &[[0.14, 0.12], [0.18, 0.30]]);
    let top = t + 0.75;
    for s in ss.iter().filter(|s| s.street()) {
        let f = flat(s.l);
        let lead = strong(f.n);
        for h in 0..f.n {
            // (those that lead a long row are a step higher)
            let (c, all) = (f.one * (h as f64 + 0.5), [[f.one * 0.36, 0.45], [f.one * 0.27, 0.52], [f.one * 0.14, 0.50]]);
            gable(k, s, c, top + 0.10, &all[!lead[h] as usize..]);
            if k.m.mid() { diamond(k, s, "Band", [c, top + 0.28], [0.62, 0.62], 0.02); diamond(k, s, "Stone", [c, top + 0.28], [0.26, 0.26], 0.035) }
            // a stone-capped post between two houses
            if h > 0 { let u = f.one * h as f64; k.bx(s, "Wall", [u - 0.34, u + 0.34], [-0.38, 0.10], [t, top + 0.30], "b"); k.bx(s, "Stone", [u - 0.42, u + 0.42], [-0.46, 0.18], [top + 0.30, top + 0.44], "") }
        }
    }
    top
}
/// What the wall round a door is at the street, and the door itself.
fn door(k: &mut Kit, s: &Side, c: f64, ground: u8) {
    let (z0, z1) = if ground == 1 { (UP, UP + 2.55) } else { (0.12, 2.85) };
    let h = hole([c - 0.60, c + 0.60], z0, z1);
    if k.m.l == 2 { k.quad(s, "Far", s.span(0.0), [0.0, GH], 0.0); k.quad(s, "Stone", [c - 0.8, c + 0.8], [z0, z1 + 0.4], 0.02); k.quad(s, "Door", h.u, h.z, 0.04); if ground == 1 { stoop(k, s, c, z0) } else { hood(k, s, c, z1) } return }
    k.panel(s, "Wall", s.span(0.0), [0.0, GH], 0.0, &[h]);
    k.win(s, &h, 0.0, "Stone", &Win { panes: Panes::One, deep: 0.32, frame: "Door", ..WIN });
    k.door(s, [c - 0.53, c + 0.53], z0, z0 + 2.1, -0.20, "Door", "Shop", 1);
    // stone posts and a small hood
    for u in [[c - 0.84, c - 0.60], [c + 0.60, c + 0.84]] { k.pier(s, "Stone", u, [0.0, 0.12], [z0, z1], false) }
    if ground == 1 { k.steps(&[s.part(c - 0.90, c + 0.90)], "Stone", z1, 0.0, &[[0.26, 0.14], [0.12, 0.34], [0.12, 0.46]]); stoop(k, s, c, z0) }
    else {
        stripes(k, s, s.span(0.0), 0.0, &[[c - 0.84, c + 0.84]], [0.0, z1 + 0.1]);
        hood(k, s, c, z1);
        if k.m.near() { k.bx(s, "Stone", [c - 0.92, c + 0.92], [0.0, 0.36], [0.0, z0], "kb") }
    }
}
/// A small roof of sheet metal over a door, on two brackets.
fn hood(k: &mut Kit, s: &Side, c: f64, z: f64) {
    let (h, o, a, b) = (1.02, 0.95, z + 0.20, z + 0.72);
    let q = |u: f64, w: f64, z: f64| s.at(c + u, w, z);
    k.m.quad("Slate", q(-h, o, a), q(h, o, a), q(h, 0.0, b), q(-h, 0.0, b));
    if !k.m.mid() { return }
    k.quad(s, "Stone", [c - 0.84, c + 0.84], [z, a], 0.03);
    k.quad(s, "Slate", [c - h, c + h], [a - 0.14, a], o);
    for (u, turn) in [(-h, false), (h, true)] { let mut p = vec![q(u, 0.0, a - 0.14), q(u, o, a - 0.14), q(u, o, a), q(u, 0.0, b)]; if turn { p.reverse() } k.m.poly("Slate", &p) }
    if k.m.near() { k.strip(s, "Slate", Some([c - h, c + h]), 0.0, o, a - 0.14, false); for u in [c - 0.86, c + 0.74] { k.bx(s, "Stone", [u, u + 0.12], [0.0, 0.70], [z - 0.30, a - 0.14], "kt") } }
}
/// Stone steps up to a door, with iron rails.
fn stoop(k: &mut Kit, s: &Side, c: f64, z: f64) {
    let (u, land, out) = ([c - 0.78, c + 0.78], 0.62, 1.72);
    let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
    if k.m.near() {
        let n = 5;
        for i in 0..n { k.bx(s, "Stone", u, [0.0, land + (out - land) * (n - 1 - i) as f64 / (n - 1) as f64], [z * i as f64 / n as f64, z * (i + 1) as f64 / n as f64], "kb") }
    } else {
        k.m.quad("Stone", q(u[0], out + 0.2, 0.0), q(u[1], out + 0.2, 0.0), q(u[1], land, z), q(u[0], land, z));
        if k.m.l == 2 { return }
        k.strip(s, "Stone", Some(u), 0.0, land, z, true);
        k.m.poly("Stone", &[q(u[0], 0.0, 0.0), q(u[0], out + 0.2, 0.0), q(u[0], land, z), q(u[0], 0.0, z)]);
        k.m.poly("Stone", &[q(u[1], out + 0.2, 0.0), q(u[1], 0.0, 0.0), q(u[1], 0.0, z), q(u[1], land, z)]);
    }
    for x in [u[0] + 0.05, u[1] - 0.05] {
        let p = [q(x, 0.05, z), q(x, land, z), q(x, out + 0.05, 0.1)];
        // (its pickets look the way the player looks from)
        if s.main() { k.rail(&[p[2], p[1], p[0]], 0.92, "Iron") } else { k.rail(&p, 0.92, "Iron") }
        k.bx(s, "Iron", [x - 0.06, x + 0.06], [out - 0.02, out + 0.10], [0.0, 1.15], "b");
    }
}
/// The foot of the walls: a plinth of stone, left out at the doors.
fn foot(k: &mut Kit, low: &[Side], ground: u8) {
    let h = if ground == 1 { UP } else { 0.6 };
    if !k.m.near() { let o = k.m.pick(0.06, 0.06, 0.03); for s in low { k.quad(s, "Base", s.span(o), [0.0, h + 0.12], o) } return }
    k.steps(low, "Base", 0.0, 0.0, &[[h, 0.06], [0.14, 0.12]]);
}
/// A low iron fence before the bows, from stoop to stoop and round the corner.
fn fence(k: &mut Kit, b: [f64; 4], doors: &[(Side, f64)]) {
    let w = BOW + 0.30;
    let end = [[b[0], b[1] - w, 0.0], [b[2] + w, b[3], 0.0]];
    for i in 0..=doors.len() {
        let gate = |j: usize, by: f64| { let (s, u) = &doors[j]; (s.at(u + by, w, 0.0), s.main()) };
        let (p, south) = if i == 0 { (end[0], true) } else { gate(i - 1, 0.80) };
        let (q, still) = if i == doors.len() { (end[1], false) } else { gate(i, -0.80) };
        if south && !still { k.rail(&[p, [b[2] + w, b[1] - w, 0.0], q], 0.85, "Iron") } else { k.rail(&[p, q], 0.85, "Iron") }
    }
}
/// The street level as shops, flush with the bows over it. Returns the top of its cornice.
fn shops(k: &mut Kit, b: [f64; 4], o: f64) -> f64 {
    let ss = sides(&rect(b[0], b[1] - o, b[2] + o, b[3]));
    let shop = Shop { awning: "Awning", ..SHOP };
    let one = ss[0].l / round_even(ss[0].l / 8.0).max(1.0);
    let win = Win { sill: "Stone", ..WIN };
    k.street(&ss, &Street { wall: "Metal", bay: one / 2.0, pier: 0.45, end: 0.55, head: 0.45, shop: &shop, entry: Entry { wide: 1.7, head: 0.8, ..ENTRY }, win: &win, ..STREET }, GH, 0.0);
    let top = k.steps(&ss, "Metal", GH, 0.0, &[[0.14, 0.16], [0.14, 0.34], [0.10, 0.42]]);
    // (their roof in front of the houses, to the very end where a back begins)
    if o > 0.1 { for s in ss.iter().filter(|s| s.street()) {
        let (i, q) = (s.span(-o), |u: f64, w: f64| s.at(u, w, top));
        k.m.poly("Metal", &[q(if s.main() { 0.0 } else { i[0] }, -o), q(0.0, 0.0), q(s.l, 0.0), q(if s.main() { i[1] } else { s.l }, -o)]);
    } }
    top
}
/// The pressed metal cornice on its brackets, round every bow, over a frieze of diamonds.
fn crown(k: &mut Kit, ss: &[Side], kind: &[Bit], z: f64, fine: bool) -> f64 {
    let z = z + 0.30;
    if k.m.near() { for (s, b) in ss.iter().zip(kind) { let c = match *b { Bit::Light(_) => vec![0.25, 0.75], Bit::Door(_) => vec![0.2, 0.5, 0.8], _ => continue }; for t in c { diamond(k, s, "Band", [s.l * t, z - 0.32], [0.20, 0.24], 0.015) } } }
    if !fine { brackets(k, ss, kind, z + 0.58); return z + 0.96 }
    let t = k.steps(ss, "Metal", z, 0.0, &[[0.14, 0.12], [0.44, 0.06]]);
    brackets(k, ss, kind, t);
    k.steps(ss, "Metal", t, 0.0, &[[0.12, 0.44], [0.16, 0.60], [0.10, 0.68]])
}
/// The houses that lead a long row, its ends and its middle, have a gable behind the cornice.
fn leaders(k: &mut Kit, ss: &[Side], kind: &[Bit], z: f64) {
    for main in [true, false] {
        let doors: Vec<(&Side, f64)> = ss.iter().zip(kind).filter_map(|(s, b)| if let (Bit::Door(c), true) = (*b, s.main() == main) { Some((s, c)) } else { None }).collect();
        for ((s, c), _) in doors.iter().zip(strong(doors.len())).filter(|d| d.1) {
            gable(k, s, *c, z, &[[2.0, 0.62], [1.05, 0.46]]);
            if k.m.mid() { diamond(k, s, "Band", [*c, z + 0.56], [0.42, 0.42], 0.02) }
        }
    }
}
fn brackets(k: &mut Kit, ss: &[Side], kind: &[Bit], t: f64) {
    for (s, b) in ss.iter().zip(kind) {
        let at: Vec<f64> = match b { Bit::Back | Bit::Pier => continue, Bit::Light(_) => vec![0.10, s.l - 0.10], _ => { let n = (s.l / if k.lean > 0 { 1.24 } else { 0.62 }).round().max(1.0) as usize; (0..n).map(|i| (i as f64 + 0.5) * s.l / n as f64).collect() } };
        k.row(s, "Metal", &at, 0.06, t - 0.42, [0.15, 0.42, 0.36]);
    }
}
/// The low cone over the round corner.
fn cap(k: &mut Kit, c: &Round, roof: f64, top: f64) {
    let n = k.m.pick(20, 12, 8);
    let ring = |r: f64| ngon(c.c[0], c.c[1], r, n, 0.5);
    k.m.prism("Wall", &ring(c.r - 0.08), roof, top, None, None);
    let (e, tip) = (c.r + 0.34, roof + 3.0);
    let mid = top + (tip - top) * 0.36;
    k.m.loft("Slate", &ring(e), &ring(c.r * 0.60), top, mid);
    let a = ring(c.r * 0.60);
    for i in 0..n { k.m.poly("Slate", &[at(a[i], mid), at(a[(i + 1) % n], mid), at(c.c, tip)]) }
    k.m.bx("Slate", c.c[0] - 0.12, c.c[1] - 0.12, tip - 0.2, c.c[0] + 0.12, c.c[1] + 0.12, tip + 0.5, "b");
}
