//! BRICK OFFICE BLOCK, after 375 Hudson Street, New York, 1987: warm brick with a band of pale stone at every floor, square windows
//! in pairs, solid brick bays at the ends and over the entrance, a stone base with square columns. Shapes: a stone top floor
//! under a deep cornice; a top that steps back twice; a round street corner with bands of glass.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot, Tray};
use std::ops::Range;

const GH: f64 = 5.2;
const FL: f64 = 3.8;
/// the square windows: sill and head over the floor, width, and the brick between the two of a pair
const SILL: f64 = 0.82;
const HEAD: f64 = 2.88;
const WIDE: f64 = 1.90;
const GAP: f64 = 0.34;
/// about so wide is a bay with its pair of windows
const PITCH: f64 = 5.1;
/// so far the strong bays stand in front of the banded wall, and so far the base in front of the walls over it
const OUT: f64 = 0.45;
const FOOT: f64 = 0.20;
/// the parapet: how thick what stands up on it is
const THICK: f64 = 0.34;

/// What a piece of a front is: a strong bay, the banded wall between two of them, the bay over the entrance, a piece of the
/// round corner, or the short wall where one steps out in front of the other.
#[derive(Clone, Copy, PartialEq)]
enum Kind { Strong, Field, Door, Round, Turn }
/// One piece of a front, and its bays: where the windows of each are, and how many stand side by side there.
struct Front { s: Side, kind: Kind, bays: Vec<(V2, usize)> }
/// One tier of the building: its outline, its walls, and those with something on the parapet over them.
struct Tier { ring: Vec<V2>, fr: Vec<Front>, all: Vec<Side>, up: Vec<(Side, Kind)> }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (h, n) = ([lot.w / 2.0 - 0.35 - OUT, lot.d / 2.0 - 0.35 - OUT], lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let r = if lot.shape == 3 { (slim * 0.27).clamp(2.2, 6.0) } else { 0.0 };
    // the tiers that step back: a floor each, more in a tall building
    let steps = if lot.shape != 2 { 0 } else if n >= 6 && slim > 9.5 { 2 } else { 1 };
    let each = round_even(n as f64 / 9.0).max(1.0) as i32;
    let main = n - steps * each;
    let base = if main >= 16 { 3 } else if main >= 6 { 2 } else { 1 };
    k.foot(base);
    let attic = if steps > 0 { 0 } else { match main - base { 22.. => 3, 11.. => 2, 2.. => 1, _ => 0 } };
    let door = cl((2.0 * h[0] - 6.6) * 0.36, 2.9, 5.2);
    let t = plan(&k, h, true, r, door);
    foot(&mut k, &t, lot.ground, base, cl(slim * 0.12, 1.4, 2.2));
    let mut z = k.steps(&t.all, "Stone", k.z(base) - 0.50, 0.0, &[[0.42, 0.46], [0.16, 0.58], [0.24, 0.74]]);
    // the brick; in a tall building a broad belt of stone goes round it every eight floors or so
    let (f0, f1) = (base, main - attic);
    let parts = round_even((f1 - f0) as f64 / 8.0).max(1.0) as i32;
    for i in 0..parts {
        let f = [f0 + (f1 - f0) * i / parts, f0 + (f1 - f0) * (i + 1) / parts];
        shaft(&mut k, &t, z, f[0]..f[1]);
        if i + 1 < parts { z = k.steps(&t.all, "Stone", k.z(f[1]) - 0.76, 0.0, &[[0.60, 0.28], [0.20, 0.44], [0.26, 0.60]]) }
    }
    if attic > 0 {
        let z0 = k.steps(&t.all, "Stone", k.z(f1) - 0.16, 0.0, &[[0.20, 0.24], [0.26, 0.46]]);
        crown(&mut k, &t, z0, f1..main, lot.shape == 3);
    }
    top(&mut k, &t, main, if steps > 0 { 0 } else { 2 });
    k.area(&t.ring, main);
    if steps == 0 { tray(&mut k, h, r, main) }
    let set = (slim * 0.10).clamp(0.9, 2.6);
    for i in 1..=steps {
        let (h, f) = ([h[0] - set * i as f64, h[1] - set * i as f64], main + each * (i - 1));
        let (t, z, last) = (plan(&k, h, false, 0.0, door), k.z(f), i == steps);
        if last { crown(&mut k, &t, z, f..f + each, false) } else { shaft(&mut k, &t, z, f..f + each) }
        top(&mut k, &t, f + each, last as u8);
        k.area(&t.ring, each);
        if last { tray(&mut k, h, 0.0, n) }
    }
    k.info
}

/// The outline of a tier whose banded walls stand `h` from its middle, and what each piece of it is. `ends`: strong bays at its
/// corners; `r`: how round its street corner is; `door`: how wide the bay over the entrance is.
fn plan(k: &Kit, h: V2, ends: bool, r: f64, door: f64) -> Tier {
    // (from afar all in one plane)
    let o = k.m.pick(OUT, OUT, 0.0);
    let far = if ends { k.m.pick(0.0, 0.0, 0.3) } else { 0.0 };
    let h = [h[0] + far, h[1] + far];
    let mut p: Vec<(V2, Kind)> = vec![];
    for i in 0..4 {
        let d: V2 = [[1.0, 0.0], [0.0, 1.0], [-1.0, 0.0], [0.0, -1.0]][i];
        let (along, deep) = if i % 2 == 0 { (h[0], h[1]) } else { (h[1], h[0]) };
        let l = 2.0 * along;
        let at = |u: f64, w: f64| -> V2 { [d[0] * (u - along) + d[1] * (deep + w), d[1] * (u - along) - d[0] * (deep + w)] };
        let e = if ends { cl(l * 0.15, 1.9, 3.3) } else { 0.0 };
        let (from, to) = (i == 1 && r > 0.0, i == 0 && r > 0.0);
        let (a, b) = (if from { r - o } else { e }, if to { l + o - r } else { l - e });
        let f = (b - a - door) / 2.0;
        let mut q: Vec<(V2, Kind)> = vec![];
        if i == 0 && f >= 2.4 { fields(a, a + f, &mut q); q.push(([a + f, b - f], Kind::Door)); fields(b - f, b, &mut q) }
        else if i == 0 && ends { q.push(([a, b], Kind::Door)) }
        else { fields(a, b, &mut q) }
        let mut was = if ends || from { o } else { 0.0 };
        if ends && !from { p.push((at(-o, o), Kind::Strong)) }
        for (u, kind) in q {
            let w = if kind == Kind::Field { 0.0 } else { o };
            if w != was { p.push((at(u[0], was), Kind::Turn)) }
            p.push((at(u[0], w), kind));
            was = w;
        }
        if (ends || to) && was != o { p.push((at(b, was), Kind::Turn)) }
        if ends && !to { p.push((at(b, o), Kind::Strong)) }
        if to {
            let n = if r < 3.3 { k.m.pick(4, 3, 2) } else { k.m.pick(6, 4, 3) };
            let c = [h[0] + o - r, -h[1] - o + r];
            for j in 0..n { let t = std::f64::consts::FRAC_PI_2 * (j as f64 / n as f64 - 1.0); p.push(([c[0] + r * t.cos(), c[1] + r * t.sin()], Kind::Round)) }
        }
    }
    let ring: Vec<V2> = p.iter().map(|p| p.0).collect();
    let (mut fr, mut up): (Vec<Front>, Vec<(Side, Kind)>) = (vec![], vec![]);
    for (s, p) in sides(&ring).into_iter().zip(&p) {
        if !matches!(p.1, Kind::Field | Kind::Turn) { up.push((s, p.1)) }
        let bays = match p.1 { Kind::Field => pairs(s.l), Kind::Strong => spread(s.l, 0.0, 3.8, WIDE.min(s.l - 1.2)).into_iter().map(|u| (u, 1)).collect(), _ => vec![] };
        // (from afar a strong bay and the wall beside it are one)
        match fr.last_mut() {
            Some(q) if !k.m.mid() && !bays.is_empty() && !q.bays.is_empty() && (q.s.d[0] * s.d[0] + q.s.d[1] * s.d[1]) > 0.99 => {
                q.bays.extend(bays.iter().map(|(u, n)| ([u[0] + q.s.l, u[1] + q.s.l], *n)));
                (q.s.l, q.s.e[1], q.kind) = (q.s.l + s.l, s.e[1], Kind::Field);
            }
            _ => fr.push(Front { s, kind: p.1, bays }),
        }
    }
    let all: Vec<Side> = fr.iter().map(|f| f.s).collect();
    Tier { ring: all.iter().map(|s| s.a).collect(), fr, all, up }
}
/// The banded wall from `a` to `b`, with strong bays in it where it grows too long.
fn fields(a: f64, b: f64, q: &mut Vec<(V2, Kind)>) {
    let n = ((b - a) / 38.0).round().max(1.0) as usize;
    let one = (b - a + 3.4) / n as f64;
    for i in 0..n {
        let u = a + one * i as f64;
        q.push(([u, u + one - 3.4], Kind::Field));
        if i + 1 < n { q.push(([u + one - 3.4, u + one], Kind::Strong)) }
    }
}
/// The bays of a banded wall `l` long: two windows in each (in an odd bay one or three).
fn pairs(l: f64) -> Vec<(V2, usize)> {
    let n = round_even(l / PITCH).max(1.0);
    let b = l / n;
    let many = if b > 6.0 { 3 } else if b < 3.3 { 1 } else { 2 };
    let w = (b - 0.95).min(many as f64 * (WIDE + GAP) - GAP);
    (0..n as usize).map(|i| { let c = (i as f64 + 0.5) * b; ([c - w / 2.0, c + w / 2.0], many) }).collect()
}
/// The windows of a front; `more`: so many more in a bay that has more than one. (From afar they are as wide as they look: one sees
/// the stone at their sides and not the glass behind it.)
fn cols(k: &Kit, f: &Front, more: usize, gap: f64) -> Vec<V2> {
    let i = k.m.pick(0.0, 0.0, 0.14);
    f.bays.iter().flat_map(|(u, n)| split(&[*u], if *n > 1 { n + more } else { 1 }, gap)).map(|u| [u[0] + i, u[1] - i]).collect()
}
/// Where a front's bays meet.
fn seams(f: &Front) -> Vec<f64> { f.bays.windows(2).map(|b| (b[0].0[1] + b[1].0[0]) / 2.0).collect() }
/// The glass of a piece of the round corner: from end to end, but for the wall where the curve begins and ends.
fn curve(fr: &[Front], i: usize) -> V2 {
    let round = |j: usize| fr[j % fr.len()].kind == Kind::Round;
    let (l, e) = (fr[i].s.l, 0.42f64.min(fr[i].s.l * 0.4));
    [if round(i + fr.len() - 1) { 0.0 } else { e }, if round(i + 1) { l } else { l - e }]
}

/// The brick floors: pairs of square windows between flat piers, and one framed window in a strong bay.
fn shaft(k: &mut Kit, t: &Tier, z0: f64, floors: Range<i32>) {
    if floors.is_empty() { return }
    let z = [z0, k.z(floors.end)];
    let rows = k.rows(floors.start, floors.end, SILL, HEAD);
    for (i, f) in t.fr.iter().enumerate() {
        let s = &f.s;
        let u = s.span(0.0);
        // (plainer ones at the back and in the round corner)
        let panes = if s.street() && f.kind != Kind::Round { Panes::Tee(1) } else { Panes::One };
        let win = Win { panes, frame: "Frame", deep: 0.24, bar: k.m.pick(0.09, 0.09, 0.0), jamb: "Stone", ..WIN };
        let wall = Grid { z, rows: &rows, win: &win, ..GRID };
        match f.kind {
            Kind::Turn => k.quad(s, "Wall", u, z, 0.0),
            Kind::Field => {
                // (on a very large building a pair is one opening, and the brick between the two stands in front of it)
                let one = k.lean > 1 && k.m.near();
                let at: Vec<V2> = if one { f.bays.iter().map(|b| b.0).collect() } else { cols(k, f, 0, GAP) };
                k.grid(s, &Grid { u, cols: &at, apron: "Inlay", ..wall });
                if one { for p in cols(k, f, 0, GAP).windows(2).filter(|p| p[1][0] - p[0][1] < GAP + 0.01) { k.pier(s, "Wall", [p[0][1], p[1][0]], [-0.29, 0.01], z, false) } }
                if k.m.mid() { for c in seams(f) { k.pier(s, "Wall", [c - 0.34, c + 0.34], [0.0, 0.20], z, false) } }
            }
            Kind::Strong => k.grid(s, &Grid { u, cols: &cols(k, f, 0, GAP), win: &Win { trim: "Stone", trim_w: 0.24, ..win }, ..wall }),
            Kind::Door => slot(k, s, "Wall", z, floors.clone()),
            Kind::Round => k.grid(s, &Grid { u, cols: &[curve(&t.fr, i)], ..wall }),
        }
    }
    bands(k, t, floors, [SILL - 0.46, 0.46], [0.28, 0.07]);
}
/// A band of stone at every floor but the first, `z` over it and so high: a ledge on the banded walls (`out[0]`), nearly flat on
/// the strong bays (`out[1]`), and none in front of the glass over the entrance.
fn bands(k: &mut Kit, t: &Tier, floors: Range<i32>, z: V2, out: V2) {
    let mut on: Vec<(Side, f64)> = vec![];
    for f in &t.fr {
        match f.kind {
            // (it dies into the strong bay beside it)
            Kind::Field => on.push((Side { e: f.s.e.map(|e| e.max(0.0)), ..f.s }, out[0])),
            Kind::Door => { let e = cheek(&f.s) - 0.22; on.extend([(f.s.part(0.0, e), out[1]), (f.s.part(f.s.l - e, f.s.l), out[1])]) }
            Kind::Turn if !k.m.near() => {}
            _ => on.push((f.s, out[1])),
        }
    }
    for f in floors.start + 1..floors.end { for (s, o) in &on {
        let (y, y1, o) = (k.z(f) + z[0], k.z(f) + z[0] + z[1], *o);
        if !k.m.mid() {
            // (from afar as high as it looks from above, with the light on it and on the sills behind it)
            k.quad(s, "Stone", s.span(0.2), [y - 0.7 * out[0], y1 + 0.25], 0.2)
        } else if o > 0.1 { k.course(&[*s], "Stone", y, z[1], o); }
        else {
            k.quad(s, "Stone", s.span(o), [y, y1], o);
            if k.m.near() { k.strip(s, "Stone", None, 0.0, o, y1, true) }
        }
    } }
}
/// how wide the brick is on either side of the glass over the entrance
fn cheek(s: &Side) -> f64 { cl(s.l * 0.16, 0.60, 0.85) }
/// The bay over the entrance: metal and glass from floor to floor, set into the wall in a frame of stone.
fn slot(k: &mut Kit, s: &Side, mat: &str, z: V2, floors: Range<i32>) {
    let (e, back) = (cheek(s), k.m.pick(-0.24, -0.24, 0.0));
    let u = [e, s.l - e];
    for q in [[0.0, u[0]], [u[1], s.l]] { k.quad(s, mat, q, z, 0.0) }
    let c = s.part(u[0], u[1]);
    let n = ((u[1] - u[0]) / 1.35).round().max(2.0) as usize;
    let cols = split(&[[0.10, c.l - 0.10]], n, 0.14);
    let win = Win { panes: Panes::One, frame: "Frame", deep: 0.10, bar: k.m.pick(0.07, 0.07, 0.0), ..WIN };
    k.grid(&c, &Grid { mat: "Panel", u: [0.0, c.l], z, w: back, cols: &cols, rows: &k.rows(floors.start, floors.end, 0.40, 3.05), win: &win, ..GRID });
    if !k.m.mid() { return }
    if k.m.near() { for q in cols.windows(2) { k.pier(&c, "Frame", [q[0][1] + 0.02, q[1][0] - 0.02], [back, back + 0.16], z, false) } }
    let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
    k.m.quad("Stone", q(u[0], 0.0, z[0]), q(u[0], back, z[0]), q(u[0], back, z[1]), q(u[0], 0.0, z[1]));
    k.m.quad("Stone", q(u[1], back, z[0]), q(u[1], 0.0, z[0]), q(u[1], 0.0, z[1]), q(u[1], back, z[1]));
    k.strip(s, "Stone", Some(u), back, 0.0, z[0], true);
    k.strip(s, "Stone", Some(u), back, 0.0, z[1], false);
    for a in [[u[0] - 0.22, u[0]], [u[1], u[1] + 0.22]] { k.pier(s, "Stone", a, [0.0, 0.10], z, false) }
}
/// The stone floors under the roof: three smaller windows to a bay between pilasters. `glass`: a band of glass and metal instead.
fn crown(k: &mut Kit, t: &Tier, z0: f64, floors: Range<i32>, glass: bool) {
    let z = [z0, k.z(floors.end)];
    let (rows, tall) = (k.rows(floors.start, floors.end, 0.78, 2.80), k.rows(floors.start, floors.end, 0.40, 3.05));
    let win = Win { panes: Panes::One, frame: "Frame", deep: 0.26, bar: k.m.pick(0.08, 0.08, 0.0), ..WIN };
    let stone = Grid { mat: "Base", z, rows: &rows, win: &win, ..GRID };
    for (i, f) in t.fr.iter().enumerate() {
        let s = &f.s;
        let u = s.span(0.0);
        match f.kind {
            Kind::Turn => k.quad(s, "Base", u, z, 0.0),
            Kind::Field if glass => {
                let n = (s.l / 1.55).round().max(1.0) as usize;
                k.grid(s, &Grid { mat: "Panel", u, cols: &split(&[[0.12, s.l - 0.12]], n, 0.16), rows: &tall, win: &Win { deep: 0.12, ..win }, ..stone });
            }
            Kind::Field | Kind::Strong => {
                k.grid(s, &Grid { u, cols: &cols(k, f, 1, 0.30), ..stone });
                if k.m.mid() { for c in seams(f) { k.pier(s, "Stone", [c - 0.34, c + 0.34], [0.0, 0.22], z, false) } }
            }
            Kind::Door => slot(k, s, "Base", z, floors.clone()),
            Kind::Round => k.grid(s, &Grid { u, cols: &[curve(&t.fr, i)], rows: &tall, ..stone }),
        }
    }
    if !glass { bands(k, t, floors, [0.46, 0.32], [0.14, 0.07]) }
}
/// The top of a tier: its cornice (2: the great one, on blocks; 1: the one of a stepped top; 0: of a tier with another on it), its
/// parapet, and what stands up on it over the strong bays and the entrance.
fn top(k: &mut Kit, t: &Tier, floor: i32, size: u8) {
    let z = k.z(floor);
    let y = match size {
        2 => {
            let y = k.steps(&t.all, "Stone", z - 0.42, 0.0, &[[0.26, 0.10], [0.20, 0.24]]);
            if k.m.mid() { for s in t.all.iter().filter(|s| s.street() && s.l > 1.5) {
                let (a, b) = (s.u0(0.45) + 0.2, s.u1(0.45) - 0.2);
                let n = ((b - a) / 1.05).round().max(1.0);
                let at: Vec<f64> = (0..=n as usize).map(|i| a + (b - a) * i as f64 / n).collect();
                k.row(s, "Stone", &at, 0.2, y, [0.38, 0.36, 0.48]);
            } }
            k.steps(&t.all, "Stone", y + 0.36, 0.0, &[[0.16, 0.80], [0.30, 0.95]])
        }
        1 => k.steps(&t.all, "Stone", z - 0.34, 0.0, &[[0.28, 0.12], [0.18, 0.44], [0.28, 0.72]]),
        _ => k.steps(&t.all, "Stone", z - 0.30, 0.0, &[[0.26, 0.10], [0.16, 0.32], [0.24, 0.48]]),
    };
    let (wall, high) = if size > 0 { ("Base", 0.62) } else { ("Wall", 0.70) };
    k.roof(&t.ring, z, y - z + high, wall, "Stone", "Roof", true);
    let p = y + high + 0.10;
    for (s, kind) in &t.up {
        let raise = |k: &mut Kit, u: V2, z: V2| {
            if !k.m.mid() { k.bx(s, wall, u, [-THICK, 0.0], [z[0], z[1] + 0.16], "b"); return }
            k.bx(s, wall, u, [-THICK, 0.0], z, "b");
            k.bx(s, "Stone", [u[0] - 0.07, u[1] + 0.07], [-THICK - 0.07, 0.07], [z[1], z[1] + 0.16], if k.m.near() { "" } else { "b" });
        };
        // (the two walls of a corner share its post)
        if *kind != Kind::Door { raise(k, [if s.e[0] > 0.5 { THICK } else { 0.0 }, s.l], [p, p + 0.75]) }
        else if size > 0 { raise(k, [0.0, s.l], [p, p + 0.75]); raise(k, [s.l * 0.24, s.l * 0.76], [p + 0.91, p + 1.55]) }
    }
}
/// The free roof for the game: inside the parapets, clear of a round corner.
fn tray(k: &mut Kit, h: V2, r: f64, floor: i32) {
    let i = 0.46;
    let c = if r > 0.0 { (r - OUT - i - (r - i) * std::f64::consts::FRAC_1_SQRT_2).max(0.0) } else { 0.0 };
    let t = Tray { x0: i - h[0], y0: i - h[1] + c, x1: h[0] - i - c, y1: h[1] - i, z: k.z(floor) + 0.02 };
    if t.x1 - t.x0 > 2.0 && t.y1 - t.y0 > 2.0 { k.info.trays.push(t) }
}

/// The stone base, its floors joined by square columns: windows or shopfronts between them, the entrance in the middle.
/// Street level 3: the shops stand `deep` metres back behind the columns.
fn foot(k: &mut Kit, t: &Tier, ground: u8, floors: i32, deep: f64) {
    let (w, top) = (FOOT, k.z(floors) - 0.50);
    let head = (GH - 0.55).min(top - 0.30);
    let win = Win { panes: Panes::Tee(2), frame: "Frame", deep: 0.34, bar: k.m.pick(0.09, 0.09, 0.0), sill: "Stone", ..WIN };
    let up = k.rows(1, floors, 0.45, 2.78);
    let rows = [vec![[0.62, head]], up.clone()].concat();
    let fr = &t.fr;
    // (the entrance first: the game takes the first door for the main one)
    let order = (0..fr.len()).filter(|i| fr[*i].kind == Kind::Door).chain((0..fr.len()).filter(|i| fr[*i].kind != Kind::Door));
    for i in order {
        let (f, s, l) = (&fr[i], &fr[i].s, fr[i].s.span(w));
        // windows from the ground up, or only those over the shops
        let wall = Grid { mat: "Base", apron: "Panel", u: l, z: [0.0, top], w, rows: &rows, win: &win, ..GRID };
        let over = Grid { z: [head, top], rows: &up, ..wall };
        match f.kind {
            Kind::Turn => k.quad(s, "Base", l, [0.0, top], w),
            Kind::Door => {
                let wide = 3.0f64.min(s.l - 1.45).max(1.4);
                let d = hole([(s.l - wide) / 2.0, (s.l + wide) / 2.0], 0.0, head - 0.1);
                k.panel(s, "Base", l, [0.0, head], w, &[d]);
                k.entrance(s, &d, w, "Base", &Entry { frame: "Frame", stone: "Stone", cover: Cover::Metal("Frame"), lamps: s.l > 4.8, ..ENTRY });
                k.grid(s, &Grid { cols: &[d.u], win: &Win { panes: Panes::Tee(3), ..win }, ..over });
            }
            Kind::Round => {
                let c = curve(fr, i);
                let u = [[c[0].max(0.13), c[1].min(s.l - 0.13)]];
                // (one door, in the middle of the curve)
                let door = (-0.01..0.3).contains(&(s.o[0] + s.o[1]));
                if ground == 1 { k.grid(s, &Grid { cols: &u, ..wall }) } else { shops(k, s, &u, head, 0.0, "", door); k.grid(s, &Grid { cols: &u, ..over }) }
            }
            // the backs, and from afar every front
            _ if !s.street() || !k.m.mid() => {
                let shops = ground > 1 && s.street();
                let rows = [vec![[if shops { 0.0 } else { 0.62 }, head]], up.clone()].concat();
                k.grid(s, &Grid { cols: &cols(k, f, 0, k.m.pick(GAP, GAP, 0.7)), rows: &rows, ..wall });
                if shops && ground == 2 { for (u, _) in f.bays.iter().filter(|b| b.1 > 1) { k.awning(s, *u, w, head - 1.07, 1.15, 0.62, "Awning") } }
            }
            Kind::Strong => {
                let half = (s.l / 2.0 - 0.75).clamp(0.6, 1.25);
                let u: Vec<V2> = f.bays.iter().map(|(u, _)| { let m = (u[0] + u[1]) / 2.0; [m - half, m + half] }).collect();
                if ground == 2 { shops(k, s, &u, head, 0.0, "", true); k.grid(s, &Grid { cols: &u, ..over }) } else { k.grid(s, &Grid { cols: &u, ..wall }) }
            }
            Kind::Field => {
                let n = f.bays.len();
                let b = s.l / n as f64;
                let wide: Vec<V2> = (0..n).map(|j| [b * j as f64 + 0.51, b * (j + 1) as f64 - 0.51]).collect();
                // (a slighter column in the middle of a bay, under the brick between its two windows)
                let twin = b > 4.2;
                let two = if twin { split(&wide, 2, 0.70) } else { wide.clone() };
                if ground == 1 { k.grid(s, &Grid { cols: &two, ..wall }) }
                else {
                    k.grid(s, &Grid { cols: &two, ..over });
                    if ground == 3 { shops(k, s, &wide, head, deep, "", true) } else { shops(k, s, &wide, head, 0.0, "Awning", true) }
                }
                let back = if ground == 3 { -0.40 } else { w };
                for j in 0..=n { let u = b * j as f64; column(k, s, [(u - 0.46).max(l[0]), (u + 0.46).min(l[1])], back, top) }
                if twin && ground != 2 { for j in 0..n { let u = b * (j as f64 + 0.5); column(k, s, [u - 0.30, u + 0.30], back.max(-0.10), top) } }
            }
        }
    }
}
/// Shopfronts in the openings `at`; or `back` metres behind them under a ceiling: an arcade.
fn shops(k: &mut Kit, s: &Side, at: &[V2], head: f64, back: f64, awning: &str, door: bool) {
    let l = s.span(FOOT);
    let (c, w) = if back > 0.0 { (Side { e: [0.0; 2], ..*s }, -back) } else { (*s, FOOT) };
    let holes: Vec<Hole> = at.iter().map(|u| hole(*u, 0.0, if back > 0.0 { head - 0.35 } else { head })).collect();
    k.panel(&c, "Base", l, [0.0, head], w, &holes);
    let shop = Shop { frame: "Frame", foot: "Foot", deep: 0.40, awning, ..SHOP };
    for (j, h) in holes.iter().enumerate() { k.shop(&c, h, w, "Base", &shop, (door && h.w() > 1.2).then_some(if j % 2 == 0 { 0.2 } else { 0.8 })) }
    if back <= 0.0 { return }
    k.strip(&c, "Stone", Some(l), w, FOOT, head, false);
    k.strip(&c, "Foot", Some(l), w, FOOT, 0.03, true);
    let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
    k.m.quad("Base", q(l[0], FOOT, 0.0), q(l[0], w, 0.0), q(l[0], w, head), q(l[0], FOOT, head));
    k.m.quad("Base", q(l[1], w, 0.0), q(l[1], FOOT, 0.0), q(l[1], FOOT, head), q(l[1], w, head));
}
/// A square column of the base on a dark plinth, with a plain square capital. `back`: how far in it reaches.
fn column(k: &mut Kit, s: &Side, u: V2, back: f64, top: f64) {
    let f = FOOT + 0.27;
    let hid = if back < 0.0 { "" } else { "k" };
    if !k.m.near() { k.bx(s, "Stone", u, [back, f], [0.0, top], &format!("bt{hid}")); return }
    k.bx(s, "Foot", [u[0] - 0.05, u[1] + 0.05], [back, f + 0.05], [0.0, 0.55], &format!("b{hid}"));
    k.bx(s, "Stone", u, [back, f], [0.55, top - 0.36], &format!("bt{hid}"));
    k.bx(s, "Stone", [u[0] - 0.09, u[1] + 0.09], [back, f + 0.09], [top - 0.36, top], &format!("t{hid}"));
}
