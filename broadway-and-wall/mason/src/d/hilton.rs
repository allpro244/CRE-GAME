//! FOLDED WINDOW HOTEL, after a convention hotel on the Avenue of the Americas, New York, 1963: every room looks out of a
//! shallow folded bay of blue-grey glass over a steel panel, in calm stacks between slim stone piers; two floors of pale stone
//! and clear glass with a long marquee below, louvres and a plain stone band above. Shapes: sheer; a top that stands back by a
//! bay; solid stone ends that frame one pleated wall.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.0;
const FL: f64 = 3.35;
/// a room's window, from its floor
const SILL: f64 = 0.80;
const HEAD: f64 = 2.92;
/// how far the ridge of a fold stands out, and the stone pier beside it
const RIDGE: f64 = 0.50;
const PIER: f64 = 0.42;
/// the face of the base; that of the solid ends and of the band that closes the folds
const FACE: f64 = 0.56;
const FRAME: f64 = 0.72;
/// the parapet over a roof
const PAR: f64 = 1.1;

/// A wall: the solid stone at its ends, its folds, and how many of them stand together between broader piers. `rooms`: behind
/// both streets, for how much of each is worth drawing.
struct Front { s: Side, end: f64, bays: Vec<V2>, parts: Vec<usize>, framed: bool, rooms: usize }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - FRAME, lot.d / 2.0 - FRAME, lot.floors as i32);
    let up = if lot.shape == 2 { (n / 4).clamp(1, 8) } else { 0 };
    let low = match n - up { 24.. => 3, 7.. => 2, _ => 1 };
    k.foot(low);
    let r = [-hw, -hd, hw, hd];
    let mut fs: Vec<Front> = sides(&block(r, 0.0)).into_iter().map(|s| front(s, lot.shape == 3)).collect();
    // (every room has two windows: the more rooms, the less of each)
    let rooms = fs.iter().filter(|f| f.s.street()).map(|f| f.bays.len()).sum::<usize>() * lot.floors as usize;
    k.lean = (rooms > 320) as u8 + (rooms > 700) as u8;
    for f in &mut fs { f.rooms = rooms }

    let foot = ground(&mut k, &fs, r, lot.ground, low);
    let ss: Vec<Side> = fs.iter().map(|f| f.s).collect();
    let z = k.steps(&ss, "Base", k.z(low) - 0.10, 0.0, &[[0.42, FACE + 0.12]]);
    k.area(&block(r, 0.0), low);
    let lip = if lot.shape == 3 { 0.0 } else { 0.34 };
    tier(&mut k, &fs, r, low..n - up, [z, foot], up > 0, lip);
    if up > 0 {
        let q = [stand(&fs[0]), stand(&fs[1])];
        let r = [r[0] + q[0], r[1] + q[1], r[2] - q[0], r[3] - q[1]];
        let top: Vec<Front> = sides(&block(r, 0.0)).into_iter().zip(&fs).enumerate().map(|(i, (s, f))| above(s, f, q[i % 2])).collect();
        let z = k.z(n - up) + STEP;
        tier(&mut k, &top, r, n - up..n, [z, z], false, lip);
    }
    k.info
}

// ------------------------------------------------------------------------------------------------------------ the rhythm
fn front(s: Side, framed: bool) -> Front {
    // (the narrow side of a framed house is mostly stone, as the end of a slab)
    let end = if !framed { cl(s.l * 0.06, 0.45, 0.95) } else if s.l < 17.0 { cl(s.l * 0.22, 1.0, 3.4) } else { cl(s.l * 0.09, 2.0, 3.4) };
    let free = s.l - 2.0 * end;
    // a frame holds one pleated wall, on a very long front three or more; else slim piers stand between the folds and
    // broader ones between the parts of a long front
    let (gap, broad, parts) = if framed {
        let q = if free < 52.0 { 1 } else { 2 * (free / 52.0).round() as usize + 1 };
        (0.0, 1.9, vec![count((free - (q - 1) as f64 * 1.9) / q as f64, 3.2); q])
    } else { (0.72, 1.30, parts(count(free + 0.72, 3.9))) };
    let n = parts.iter().sum::<usize>();
    let one = (free - (n - 1) as f64 * gap - (parts.len() - 1) as f64 * (broad - gap)) / n as f64;
    let (mut u, mut bays) = (end, vec![]);
    for (i, p) in parts.iter().enumerate() {
        if i > 0 { u += broad - gap }
        for _ in 0..*p { bays.push([u, u + one]); u += one + gap }
    }
    Front { s, end, bays, parts, framed, rooms: 0 }
}
/// How many folds about `pitch` wide go into `l`: rather a number that leaves whole pairs on both sides of the door.
fn count(l: f64, pitch: f64) -> usize {
    let off = |n: usize| (l / n as f64 / pitch).ln().abs() + if n % 4 == 0 || n % 4 == 3 { 0.08 } else { 0.0 };
    let n = (l / pitch).floor().max(1.0) as usize;
    (n.max(2) - 1..n + 3).min_by(|a, b| off(*a).total_cmp(&off(*b))).unwrap()
}
/// How the folds of a long front go together: two at each end, some in the middle, and stretches of six at most, all in pairs.
fn parts(n: usize) -> Vec<usize> {
    if n < 13 { return vec![n] }
    let m = if n % 4 == 0 { 4 } else { n % 4 };
    let pairs = (n - m) / 4 - 1;
    let q = pairs.div_ceil(3);
    let run: Vec<usize> = (0..q).map(|i| 2 * (pairs / q + (i < pairs % q) as usize)).collect();
    let mut v = vec![2];
    v.extend(&run);
    v.push(m);
    v.extend(run.iter().rev());
    v.push(2);
    v
}
/// The openings of the base, each under two folds as far as they go, the odd ones in the middle of a part; and which of them
/// is the middle one of the front, for the doors.
fn openings(f: &Front) -> (Vec<V2>, usize) {
    let (mut v, mut mid, mut i) = (vec![], 0, 0);
    let x = if f.framed { 0.45 } else { 0.20 };
    for (j, &n) in f.parts.iter().enumerate() {
        let doors = j == f.parts.len() / 2;
        let core: &[usize] = match n % 4 { 0 if f.s.main() && doors => &[1, 2, 1], 0 => &[2, 2], 1 => &[1], 2 => &[2], _ => &[1, 1, 1] };
        let two = [2usize].repeat((n - core.iter().sum::<usize>()) / 4);
        if doors { mid = v.len() + two.len() + core.len() / 2 }
        for q in two.iter().chain(core).chain(&two) { v.push([f.bays[i][0] + x, f.bays[i + q - 1][1] - x]); i += q }
    }
    (v, mid)
}
/// How far the top stands back at each end of a wall: by a bay, so that its folds stand over those below; on a short wall less.
fn stand(f: &Front) -> f64 { if f.bays.len() >= 5 { f.bays[1][0] - f.bays[0][0] } else { cl(f.s.l * 0.12, 0.9, 1.8) } }
/// The wall of the top that stands `q` behind wall `f`.
fn above(s: Side, f: &Front, q: f64) -> Front {
    let n = f.bays.len();
    if n < 5 { return Front { rooms: f.rooms, ..front(s, false) } }
    Front { s, bays: f.bays[1..n - 1].iter().map(|b| [b[0] - q, b[1] - q]).collect(), parts: vec![], ..*f }
}

// ------------------------------------------------------------------------------------------------------------ the rooms
/// how high a terrace lies over the ceiling under it
const STEP: f64 = 0.15;
/// Some floors of rooms, the band that closes them and the roof. `z`: where the folds begin, and the solid ends. `under`:
/// another tier stands on it. `lip`: how far a thin slab over the band stands out.
#[allow(clippy::too_many_arguments)]
fn tier(k: &mut Kit, fs: &[Front], r: [f64; 4], floors: Range<i32>, z: V2, under: bool, lip: f64) {
    let ceiling = k.z(floors.end);
    // the plant has a low floor of its own under the last roof, behind louvres
    let plant = !under && k.n >= 8;
    let edge = ceiling + if under { STEP - 0.45 } else if plant { cl(0.045 * ceiling, 1.4, 3.0) } else { 0.35 };
    let deck = edge + if plant { cl(0.012 * ceiling, 0.45, 1.1) } else { 0.45 };
    for f in fs {
        rooms(k, f, &floors, [z[0], edge], plant.then_some([ceiling - 0.05, edge - 0.04]));
        stone(k, f, if f.framed { z[1] } else { z[0] }, [z[0], edge]);
    }
    let o = block([r[0] - FRAME, r[1] - FRAME, r[2] + FRAME, r[3] + FRAME], 0.0);
    for s in &sides(&o) { k.quad(s, "Wall", s.span(0.0), [edge, deck], 0.0); k.strip(s, "Wall", None, -FRAME, 0.0, edge, false) }
    k.roof(&o, deck, if under { 0.85 } else { PAR }, "Wall", "Cap", "Roof", under);
    if lip > 0.0 && !under { k.steps(&sides(&o), "Cap", deck + PAR - 0.18, 0.0, &[[0.32, lip]]); }
    k.area(&block(r, 0.0), floors.len() as i32);
}
/// One folded bay: two walls that meet at a ridge.
fn fold(s: &Side, u: V2) -> [Side; 2] {
    let half = (u[1] - u[0]) / 2.0;
    let out = RIDGE.min(half * 0.36);
    let (a, r, b) = (s.p(u[0], 0.0), s.p(u[0] + half, out), s.p(u[1], 0.0));
    let wall = |a: V2, b: V2, e: V2| { let l = (b[0] - a[0]).hypot(b[1] - a[1]); let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; Side { a, d, o: [d[1], -d[0]], l, e } };
    [wall(a, r, [0.0, out / half]), wall(r, b, [out / half, 0.0])]
}
/// The windows of a back, one a room.
fn rear(f: &Front) -> Vec<V2> { f.bays.iter().map(|b| { let (c, x) = ((b[0] + b[1]) / 2.0, ((b[1] - b[0]) / 2.0 - 0.2).min(1.15)); [c - x, c + x] }).collect() }
fn rooms(k: &mut Kit, f: &Front, floors: &Range<i32>, z: V2, plant: Option<V2>) {
    let (s, was) = (&f.s, k.m.l);
    let rows = k.rows(floors.start, floors.end, SILL, HEAD);
    let full = k.m.near() && k.lean == 0;
    let bar = if k.lean < 2 { 0.06 } else { 0.0 };
    let glass = Win { panes: Panes::One, deep: 0.09, bar: if k.m.near() { bar } else { 0.0 }, sill: if full { "Frame" } else { "" }, ..WIN };
    if !s.street() {
        if k.lean == 2 { k.m.l = was.max(1) }
        k.grid(s, &Grid { u: s.span(0.0), z, cols: &rear(f), rows: &rows, win: &Win { panes: Panes::Leaves(2), deep: 0.12, bar, ..glass }, apron: "Panel", ..GRID });
        k.m.l = was;
        return;
    }
    // the light line under each window, which shows the folds from far: there it stands for the whole frame and the fins too
    let half = (f.bays[0][1] - f.bays[0][0]) / 2.0;
    let more = if was == 0 { 0.0 } else { 2.0 * bar * (1.0 + (HEAD - SILL) / (half - 0.12)) };
    let top = if k.lean == 0 { [0.0, 0.20, 0.13] } else { [0.0, 0.05, 0.07] };
    let high = 0.14 + top[was as usize] + if was == 2 && f.framed { 0.08 } else { 0.0 };
    let line = |k: &mut Kit, s: &Side, u: V2, w: f64| if !full { for r in &rows { k.quad(s, "Frame", u, [r[0] - high, r[0] + more], w + 0.02) } };
    if was == 2 || was == 1 && f.rooms > 2400 {
        // from afar the folds are one flat wall, as bright as their two halves together
        let (all, w) = ([f.bays[0][0], f.bays[f.bays.len() - 1][1]], RIDGE / 2.0);
        k.m.l = 2;
        k.grid(s, &Grid { mat: "Panel", u: all, z, w, cols: &[all], rows: &rows, win: &glass, ..GRID });
        line(k, s, all, w);
        if let Some(p) = plant { k.quad(s, "Louvre", all, p, w + 0.02) }
        k.m.l = was;
        return;
    }
    // (of very many the windows have no depth)
    if was == 1 || f.rooms > 1700 { k.m.l = 2 }
    let top = plant.map_or(z[1], |p| p[0] - 0.10);
    for b in &f.bays { for (i, w) in fold(s, *b).iter().enumerate() {
        let cols = [if i == 0 { [0.12, w.l] } else { [0.0, w.l - 0.12] }];
        let g = Grid { mat: "Panel", u: [0.0, w.l], z: [z[0], top], cols: &cols, rows: &rows, win: &glass, ..GRID };
        k.grid(w, &g);
        line(k, w, cols[0], 0.0);
        if let Some(p) = plant { k.grid(w, &Grid { z: [top, z[1]], rows: &[p], win: &Win { panes: Panes::Steel(1, 6), frame: "Metal", glass: "Louvre", bar: 0.03, sill: "", ..glass }, ..g }) }
    } }
    k.m.l = was;
}
/// A face square to a wall at `u`, from `w[0]` to `w[1]` out from it, that looks to the right or to the left.
fn flank(k: &mut Kit, s: &Side, mat: &str, u: f64, w: V2, z: V2, right: bool) {
    let (a, b) = if right { (w[1], w[0]) } else { (w[0], w[1]) };
    k.m.quad_uv(mat, s.at(u, a, z[0]), s.at(u, b, z[0]), s.at(u, b, z[1]), s.at(u, a, z[1]), [[a, z[0]], [b, z[0]], [b, z[1]], [a, z[1]]], [0.0; 2])
}
/// Stone the whole height in front of a wall; at a corner of the house it goes round.
fn post(k: &mut Kit, s: &Side, u: V2, out: f64, z: V2) {
    let (l, r) = (u[0] < 0.01, u[1] > s.l - 0.01);
    k.quad(s, "Wall", [if l { s.u0(out) } else { u[0] }, if r { s.u1(out) } else { u[1] }], z, out);
    if !l { flank(k, s, "Wall", u[0], [0.0, out], z, false) }
    if !r { flank(k, s, "Wall", u[1], [0.0, out], z, true) }
    // (over an arcade one sees it from below)
    if out > FACE && z[0] > 0.0 { k.strip(s, "Wall", Some(u), FACE, out, z[0], false) }
}
/// The solid ends of a wall, from `foot` up, and the piers between its folds.
fn stone(k: &mut Kit, f: &Front, foot: f64, z: V2) {
    let (s, high) = (&f.s, [foot, z[1]]);
    let out = if f.framed { FRAME } else { PIER };
    post(k, s, [0.0, f.end], out, high);
    post(k, s, [s.l - f.end, s.l], out, high);
    if !s.street() { return }
    for b in f.bays.windows(2) {
        let g = [b[0][1], b[1][0]];
        if g[1] - g[0] < 0.1 {
            let u = [g[0] - 0.06, g[0] + 0.06];
            if k.m.near() { k.bx(s, "Frame", u, [0.0, 0.12], z, "bkt") } else if k.m.mid() { k.quad(s, "Frame", u, z, 0.12) }
        }
        else if f.framed { post(k, s, g, out, high) }
        else if g[1] - g[0] < 0.7 { k.pier(s, "Wall", g, [0.0, out], z, false) }
        else { k.pier(s, "Wall", g, [0.0, out + 0.08], z, false) }
    }
}

// ------------------------------------------------------------------------------------------------------------ the street
/// The house meets the pavement: stone with tall clear glass, with shops, or on columns. Returns where its walls begin.
fn ground(k: &mut Kit, fs: &[Front], r: [f64; 4], kind: u8, floors: i32) -> f64 {
    let (up, head) = (k.z(floors), k.z(floors) - 0.70);
    let foot = if kind == 3 { arcade(k, fs, r) } else { 0.0 };
    let shop = Shop { frame: "Metal", awning: "Awning", pane: 1.8, ..SHOP };
    let door = Entry { wide: 2.8, frame: "Frame", ..ENTRY };
    for f in fs {
        let s = &f.s;
        if !s.street() {
            let mut rows = k.rows(1, floors, SILL, HEAD);
            if foot == 0.0 { rows.insert(0, [1.2, GH - 1.1]) }
            k.grid(s, &Grid { mat: "Base", u: s.span(FACE), z: [foot, up], w: FACE, cols: &rear(f), rows: &rows, win: &Win { panes: Panes::Leaves(2), ..WIN }, ..GRID });
            continue;
        }
        let (open, mid) = openings(f);
        // each hole and what fills it: 0 the doors, 1 a shop, 2 the glass of both floors, 3 that of the upper one
        let mut holes: Vec<(Hole, u8)> = vec![];
        for (i, u) in open.iter().enumerate() {
            let way = s.main() && i == mid;
            if foot == 0.0 { holes.push(if way { (hole(*u, 0.0, GH - 0.85), 0) } else if kind == 2 { (hole(*u, 0.0, GH - 0.55), 1) } else { (hole(*u, 0.0, head), 2) }) }
            if floors > 1 && (way || kind > 1) { holes.push((hole(*u, GH + 0.30, head), 3)) }
        }
        let only: Vec<Hole> = holes.iter().map(|h| h.0).collect();
        k.panel(s, "Base", s.span(FACE), [foot, up], FACE, &only);
        holes.sort_by_key(|h| h.1);
        for (i, (h, what)) in holes.iter().enumerate() {
            match what {
                0 => k.entrance(s, h, FACE, "Base", &door),
                1 => k.shop(s, h, FACE, "Base", &shop, Some(if i % 2 == 0 { 0.2 } else { 0.8 })),
                _ => {
                    let rows: Vec<V2> = (if *what == 2 { 0 } else { 1 }..floors).map(|f| [if f == 0 { 0.50 } else { k.z(f) + 0.38 }, if f + 1 == floors { head - 0.08 } else { k.z(f + 1) - 0.60 }]).collect();
                    glazed(k, s, h, FACE, &rows)
                }
            }
        }
        if !s.main() { continue }
        // the marquee: over the doors, and as long as the front where there are no shops
        let least = [24.0, 5.0, 9.0][kind as usize - 1];
        let mut n = 0;
        while n < mid && open[mid + n][1] - open[mid - n][0] < least { n += 1 }
        let u = [open[mid - n][0] - 0.3, open[mid + n][1] + 0.3];
        let mut rods = vec![u[0] + 0.12];
        rods.extend((mid - n..mid + n).map(|i| (open[i][1] + open[i + 1][0]) / 2.0));
        rods.push(u[1] - 0.12);
        marquee(k, s, u, GH - 0.58, &rods);
    }
    foot
}
/// A deep opening in the stone filled with clear glass in slim metal, a leaf every 1.8 m, `rows` over each other.
fn glazed(k: &mut Kit, s: &Side, h: &Hole, w: f64, rows: &[V2]) {
    let back = w - k.m.pick(0.60, 0.60, 0.10);
    if k.m.mid() {
        flank(k, s, "Base", h.u[0], [back, w], h.z, true);
        flank(k, s, "Base", h.u[1], [back, w], h.z, false);
        k.strip(s, "Base", Some(h.u), back, w, h.z[1], false);
        if h.z[0] > 0.05 { k.strip(s, "Base", Some(h.u), back, w, h.z[0], true) }
    }
    let n = ((h.u[1] - h.u[0]) / 1.8).round().max(1.0) as usize;
    let cols = split(&[[h.u[0] + 0.06, h.u[1] - 0.06]], n, 0.10);
    k.grid(s, &Grid { mat: "Metal", u: h.u, z: h.z, w: back, cols: &cols, rows, win: &Win { panes: Panes::One, deep: 0.08, bar: 0.0, glass: "Shop", ..WIN }, apron: "Panel" });
}
/// A long flat roof over the pavement, lit from below, that hangs from the stone on rods.
fn marquee(k: &mut Kit, s: &Side, u: V2, z: f64, rods: &[f64]) {
    let w = [FACE, FACE + 1.5];
    k.bx(s, "Metal", u, w, [z, z + 0.36], "k");
    if !k.m.near() { return }
    k.strip(s, "Glow", Some([u[0] + 0.3, u[1] - 0.3]), w[0] + 0.3, w[1] - 0.3, z - 0.006, false);
    for r in rods { k.beam(s.at(*r, w[1] - 0.3, z + 0.36), s.at(*r, w[0], z + 1.5), 0.05, "Metal") }
}
/// An arcade along both streets: the ground floor's glass stands back, the house over it rests on square stone columns.
/// Returns its height.
fn arcade(k: &mut Kit, fs: &[Front], r: [f64; 4]) -> f64 {
    let (h, c) = (GH - 0.70, 0.80);
    let deep = cl((r[2] - r[0]).min(r[3] - r[1]) * 0.2, 1.6, 2.7);
    let [x0, y0, x1, y1] = [r[0] - FACE, r[1] - FACE, r[2] + FACE, r[3] + FACE];
    let (xi, yi) = (x1 - deep, y0 + deep);
    let door = Entry { wide: 2.8, frame: "Frame", ..ENTRY };
    for s in &sides(&rect(x0, yi, xi, y1)) {
        if !s.street() {
            k.grid(s, &Grid { mat: "Base", u: s.span(0.0), z: [0.0, h], cols: &spread(s.l, 1.2, 3.9, 2.3), rows: &[[1.2, GH - 1.1]], win: &Win { panes: Panes::Leaves(2), ..WIN }, ..GRID });
            continue;
        }
        let mut holes = vec![];
        if s.main() {
            let (open, mid) = openings(&fs[0]);
            let d = [(open[mid][0] + FACE).max(0.3), (open[mid][1] + FACE).min(s.l - 0.3)];
            for u in [[0.3, d[0] - 0.3], [d[1] + 0.3, s.l - 0.12]] { if u[1] - u[0] > 0.8 { holes.push(hole(u, 0.0, h - 0.25)) } }
            holes.push(hole(d, 0.0, h - 0.25));
        } else { holes.push(hole([0.12, s.l - 0.3], 0.0, h - 0.25)) }
        k.panel(s, "Base", s.span(0.0), [0.0, h], 0.0, &holes);
        if s.main() { let d = holes.pop().unwrap(); k.entrance(s, &d, 0.0, "Base", &door) }
        for q in &holes { glazed(k, s, q, 0.0, &[[0.50, h - 0.33]]) }
    }
    let p = |x: f64, y: f64, z: f64| [x, y, z];
    k.m.poly("Ceiling", &[p(x0, yi, h), p(xi, yi, h), p(x1, y0, h), p(x0, y0, h)]);
    k.m.poly("Ceiling", &[p(xi, yi, h), p(xi, y1, h), p(x1, y1, h), p(x1, y0, h)]);
    k.m.poly("Paving", &[p(x0, y0, 0.03), p(x1, y0, 0.03), p(xi, yi, 0.03), p(x0, yi, 0.03)]);
    k.m.poly("Paving", &[p(x1, y0, 0.03), p(x1, y1, 0.03), p(xi, y1, 0.03), p(xi, yi, 0.03)]);
    for f in fs.iter().filter(|f| f.s.street()) {
        let s = &f.s;
        let (open, _) = openings(f);
        let out = if f.framed { FRAME } else { FACE };
        // (a line of light under the ceiling)
        if k.m.near() { k.strip(s, "Glow", Some([0.8, s.l - 0.8]), FACE - deep / 2.0 - 0.45, FACE - deep / 2.0 - 0.25, h - 0.006, false) }
        // (the ends: the column at the corner belongs to the main front; in a frame the solid stone comes down)
        let (wide, mat) = if f.framed { (f.end, "Wall") } else { (c - out, "Base") };
        if s.main() { k.bx(s, mat, [-out, wide], [FACE - c, out], [0.0, h], "b") }
        k.bx(s, mat, [s.l - wide, s.l + out], [FACE - c, out], [0.0, h], "b");
        if f.framed && !s.main() { k.bx(s, mat, [c - FACE, wide], [FACE - c, out], [0.0, h], "b") }
        for q in open.windows(2) { let m = (q[0][1] + q[1][0]) / 2.0; k.bx(s, "Base", [m - c / 2.0, m + c / 2.0], [FACE - c, FACE], [0.0, h], "bt") }
    }
    h
}
