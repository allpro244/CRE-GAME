//! GRANITE, after 30 Rockefeller Plaza, New York, 1933: one tall slab of stone. Upright piers run unbroken from a base that
//! fills the lot to a flat stone coping, with dark strips of windows between them; near the top the two narrow ends step
//! back, a bay at a time, and each end stands a little inside the slab behind it. A carved doorway three floors high in the
//! middle of the main front. One shape, one street level.
//! `Lot::under`: a wing of it, the same base and the same wall under the same coping (the game puts one on the other leg
//! of an L).
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.6;
const FL: f64 = 3.6;
/// from pier to pier, about; a pier's width, and how far it stands out
const PITCH: f64 = 2.05;
const PIER: f64 = 0.70;
const OUT: f64 = 0.25;
/// from a corner of the slab to the middle of its first pier
const END: f64 = 0.52;
/// the coping along every top: how high it is, how far it stands out of the wall and in over the roof, how deep the roof lies
const COPE: f64 = 0.60;
const LIP: f64 = OUT + 0.06;
const BACK: f64 = -0.42;
const SUNK: f64 = 1.4;
/// the floors of the base that a wing has as well: its line runs on round the whole building
const LOW: i32 = 3;
/// the windows of a floor: sill and head
const SILL: f64 = 0.80;
const HEAD: f64 = 2.92;

/// The piers of a wall: where the first stands, how far apart they are, how many gaps between them.
#[derive(Clone, Copy)]
struct Bays { e: f64, b: f64, n: usize }
impl Bays {
    fn fit(l: f64, e: f64) -> Bays { let n = ((l - 2.0 * e) / PITCH).round().max(2.0) as usize; Bays { e, b: (l - 2.0 * e) / n as f64, n } }
    fn at(&self, i: usize) -> f64 { self.e + self.b * i as f64 }
}
/// The slab: which way it lies, and half its width.
struct Slab { along: bool, b: f64 }
/// One of the pieces it is made of: half its length, how much narrower it is at either side, its highest floor.
#[derive(Clone, Copy)]
struct Piece { a: f64, slim: f64, top: i32 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.25, lot.d / 2.0 - 0.25, lot.floors as i32);
    let plot = [-hw, -hd, hw, hd];
    let along = hw >= hd;
    let (long, wide) = if along { (hw, hd) } else { (hd, hw) };
    if lot.under { wing(&mut k, plot, along, long, wide, n); return k.info }
    let (w, l, h) = (2.0 * wide, 2.0 * long, k.z(n));

    // the base: on a tall one it has a second, plainer half over the first
    let base = if n < 34 { LOW } else if n < 56 { 4 } else { 5 };
    k.foot(base);
    let z = foot(&mut k, plot, base, false);
    k.area(&block(plot, 0.0), base);
    // the slab stands on it, with more roof left at its two ends
    let slab = Slab { along, b: wide - 0.75 };
    let a = long - cl((l - 20.0) * 0.13, 0.75, 4.6);

    // the steps: how many, how many floors each is high (longer from the top down), a bay each at the ends
    let steps = if n < 30 || l < 22.0 || h < 2.9 * (w * l).sqrt() { 1 } else if n < 50 || w < 36.0 { 2 } else { 3 };
    let all = [1.0, 2.4, 4.4][steps - 1];
    let first = if steps == 1 { cl(n as f64 * 0.19, 4.0, 9.0) } else { 5.0 + cl((n - 60) as f64 / 25.0, 0.0, 1.0) }.min(n as f64 * 0.30 / all);
    let notch = cl(w * 0.045, 0.6, 1.0);
    let mut p = vec![];
    // (from the lowest, which is the longest and the narrowest, up)
    let (mut a, mut top) = (a, n - (0..steps).map(|i| each(first, i)).sum::<i32>());
    for i in (0..=steps).rev() {
        p.insert(0, Piece { a, slim: notch * i as f64, top });
        if i > 0 { top += each(first, i - 1); a -= ledge(a) }
    }
    for i in 0..=steps { piece(&mut k, &slab, &p, i, base, z) }
    k.info.eaves = k.z(n);
    k.info
}
/// How many floors step `i` is high, counted from the top.
fn each(first: f64, i: usize) -> i32 { (first * [1.0, 1.4, 2.0][i]).round().max(3.0) as i32 }
/// How far the end of a piece half `a` long stands before the next one: a corner, one strip of windows and a pier.
fn ledge(a: f64) -> f64 { END + Bays::fit(2.0 * a, END).b + PIER / 2.0 }
impl Slab {
    fn plan(&self, p: &Piece) -> [f64; 4] { let (a, b) = (p.a, self.b - p.slim); if self.along { [-a, -b, a, b] } else { [-b, -a, b, a] } }
    /// this wall is one of the narrow ends
    fn end(&self, s: &Side) -> bool { (s.o[0].abs() > 0.5) == self.along }
}
/// A piece of the slab: its long walls where the one before it ends, its two end walls over the roof of the next.
fn piece(k: &mut Kit, t: &Slab, p: &[Piece], i: usize, base: i32, z0: f64) {
    let me = p[i];
    let ring = block(t.plan(&me), 0.0);
    let (last, first) = (i + 1 == p.len(), i == 0);
    // the bays across the ends stand in line, from the narrowest piece to the widest, which has room for more of them
    let low = p[p.len() - 1].slim;
    let ends = Bays::fit(2.0 * (t.b - low), END);
    let high = if first { 2.6 } else { 1.7 };
    for s in &sides(&ring) {
        if t.end(s) {
            let more = ((low - me.slim + 0.12) / ends.b).floor();
            let b = Bays { e: END + low - me.slim - more * ends.b, b: ends.b, n: ends.n + 2 * more as usize };
            if last { wall(k, s, &b, s.span(0.0), z0, base..me.top, high) } else {
                wall(k, s, &b, s.span(0.0), k.z(p[i + 1].top), p[i + 1].top..me.top, high);
                // (what one sees of it on either side of the piece in front)
                let side = p[i + 1].slim - me.slim + 0.3;
                for u in [[s.u0(OUT), side], [s.l - side, s.u1(OUT)]] { let z = [z0, k.z(p[i + 1].top)]; if k.m.near() { k.bx(s, "Stone", u, [0.0, OUT], z, "kbt") } else { k.quad(s, "Stone", u, z, OUT) } }
            }
        } else {
            let b = Bays::fit(s.l, END);
            if first { wall(k, s, &b, s.span(0.0), z0, base..me.top, high); continue }
            let u = me.a - p[i - 1].a + 0.1;
            for u in [[s.u0(0.0), u], [s.l - u, s.u1(0.0)]] { wall(k, s, &b, u, z0, base..me.top, high) }
        }
    }
    let end = k.z(me.top) + high;
    deck(k, &ring, end);
    if first { house(k, t.plan(&me), end) }
    k.area(&ring, if first { me.top - base } else { 0 });
    if !first { let more = 4.0 * (t.b - me.slim) * (me.a - p[i - 1].a); k.info.area += more * (me.top - base) as f64 }
}
/// The roof inside a coping that ends at `end`, and the wall behind that.
fn deck(k: &mut Kit, ring: &[V2], end: f64) {
    let z = end - SUNK;
    k.m.poly_uv("Roof", &ring.iter().map(|q| at(*q, z)).collect::<Vec<_>>(), ring, [0.0; 2]);
    for s in &sides(ring) { let a = s.span(BACK); k.m.quad("Stone", s.at(a[1], BACK, z), s.at(a[0], BACK, z), s.at(a[0], BACK, end), s.at(a[1], BACK, end)) }
}
/// The house for the lifts on the last roof: low, of the same stone, before its back wall. The rest of the roof is free.
fn house(k: &mut Kit, q: [f64; 4], end: f64) {
    let z = end - SUNK;
    let r = grow(q, BACK - 0.10);
    let (w, d) = (r[2] - r[0], r[3] - r[1]);
    let (x, y) = (cl(w * 0.29, 2.4, 9.0), cl(d * 0.40, 3.2, 11.0));
    let b = [-x, r[3] - 1.1 - y, x, r[3] - 1.1];
    let top = z + 3.3;
    for s in &sides(&block(b, 0.0)) {
        k.quad(s, "Stone", s.span(0.0), [z, top - 0.4], 0.0);
        k.quad(s, "Cap", s.span(0.12), [top - 0.4, top], 0.12);
        if k.m.mid() {
            k.strip(s, "Cap", None, 0.0, 0.12, top - 0.4, false);
            let n = (s.l / 2.4).round().max(1.0) as usize;
            for i in 0..n { let c = s.l * (i as f64 + 0.5) / n as f64; k.quad(s, "Panel", [c - 0.7, c + 0.7], [z + SUNK + 0.25, top - 0.65], 0.02) }
        }
    }
    k.m.poly("Roof", &block(grow(b, 0.12), 0.0).iter().map(|p| at(*p, top)).collect::<Vec<_>>());
    k.info.trays.push(crate::Tray { x0: r[0], y0: r[1], x1: r[2], y1: b[1] - 0.5, z: z + 0.02 });
}
/// Piers with strips of windows between them, from `z0` to a stone parapet `high` over the last of its floors; of a wall with
/// these bays only what lies in `u`.
fn wall(k: &mut Kit, s: &Side, b: &Bays, u: V2, z0: f64, f: Range<i32>, high: f64) {
    let (roof, half) = (k.z(f.end), PIER / 2.0);
    let end = roof + high;
    if f.is_empty() { k.quad(s, "Stone", u, [z0, end], 0.0); return }
    let rows = k.rows(f.start, f.end, SILL, HEAD);
    let head = rows[rows.len() - 1][1];
    let (near, far) = (k.m.near(), k.m.l == 2);
    // what is between two windows that stand over each other
    let mut y = z0;
    // (from afar a bay or two at the end of the slab is one surface: `mason tones`)
    let small = far && u[1] - u[0] < 6.5;
    if small { k.quad(s, "StripF", u, [z0, head + 0.05], 0.0) }
    for r in rows.iter().filter(|_| !small) {
        k.quad(s, "Panel", u, [y, r[0]], 0.0);
        if k.m.mid() && (near || u[1] - u[0] > 6.5) { k.strip(s, "Sill", Some(u), -0.16, 0.0, r[0], true) }
        if near { k.strip(s, "Panel", Some(u), -0.18, 0.0, r[1], false) }
        if near && r[0] - y > 1.0 { k.quad(s, "Sill", u, [r[0] - 0.16, r[0]], 0.03); k.quad(s, "Sill", u, [y, y + 0.12], 0.03) }
        y = r[1];
    }
    // the stone over the last windows, and the coping that all the piers end under
    k.quad(s, "Stone", u, [head, end - COPE], 0.10);
    let v = |w: f64| [if u[0] < 0.01 { s.u0(w) } else { u[0] }, if u[1] > s.l - 0.01 { s.u1(w) } else { u[1] }];
    k.quad(s, "Cap", v(LIP), [end - COPE, end], LIP);
    { let (a, b) = (v(BACK), v(LIP)); k.m.quad("Cap", s.at(a[0], BACK, end), s.at(b[0], LIP, end), s.at(b[1], LIP, end), s.at(a[1], BACK, end)) }
    if k.m.mid() { let (a, b) = (v(0.10), v(LIP)); k.m.quad("Cap", s.at(b[0], LIP, end - COPE), s.at(a[0], 0.10, end - COPE), s.at(a[1], 0.10, end - COPE), s.at(b[1], LIP, end - COPE)) }
    if k.m.mid() { k.strip(s, "Stone", Some(u), -0.16, 0.10, head, false) }
    // the glass: a room to every strip and floor, its lines behind the piers and the panels
    let first = 1.6 * (3 + (s.o[0] * 7.0 + s.o[1] * 13.0 + 20.0) as i32) as f64;
    let x = |v: f64| first + 1.6 * (v - b.e) / b.b;
    let (room, top, long) = (3.55, 3.55 * (k.n + 6) as f64, first + 1.6 * (b.n + 8) as f64);
    let g = [u[0].max(s.u0(-0.16)), u[1].min(s.u1(-0.16))];
    let sheet = |k: &mut Kit, z: V2, v: V2| k.m.quad_uv("Glass", s.at(g[0], -0.16, z[0]), s.at(g[1], -0.16, z[0]), s.at(g[1], -0.16, z[1]), s.at(g[0], -0.16, z[1]), [[x(g[0]), v[0]], [x(g[1]), v[0]], [x(g[1]), v[1]], [x(g[0]), v[1]]], [long, top]);
    if near { for (i, r) in rows.iter().enumerate() { let v = (f.start + i as i32) as f64 * room; sheet(k, [r[0] - 0.1, r[1] + 0.05], [v + 0.80, v + 3.46]) } }
    else if !small { sheet(k, [rows[0][0] - 0.1, head + 0.05], [f.start as f64 * room + 0.80, (f.end - 1) as f64 * room + 3.46]) }
    // the frames: one line up the middle of every strip and one at either side, a rail across
    let seen = |c: f64| c > u[0] - 1e-6 && c < u[1] + 1e-6;
    if near {
        for i in 0..b.n { let (p, q) = (b.at(i) + half, b.at(i + 1) - half); if !seen((p + q) / 2.0) { continue }
            for (c, t) in [(p + 0.04, 0.05), ((p + q) / 2.0, 0.035), (q - 0.04, 0.05)] { k.quad(s, "Frame", [c - t, c + t], [rows[0][0], head], -0.08) } }
        // two ribs up every metal panel, for somebody close by
        if s.street() {
            let was = std::mem::replace(&mut k.m.fine, true);
            for i in 0..b.n { let c = (b.at(i) + b.at(i + 1)) / 2.0; if seen(c) { for r in rows.windows(2) { for d in if k.n * (b.n as i32) > 1500 { &[0.0][..] } else { &[-0.17, 0.17][..] } { k.quad(s, "Sill", [c + d - 0.05, c + d + 0.05], [r[0][1] + 0.12, r[1][0] - 0.16], 0.025) } } } }
            k.m.fine = was;
        }
        for r in &rows { let c = r[0] + 0.62; k.quad(s, "Frame", u, [c - 0.035, c + 0.035], -0.075) }
    }
    // the piers
    let tip = end - COPE;
    for i in 0..=b.n {
        let c = b.at(i);
        if !seen(c) { continue }
        let v = if i == 0 { [s.u0(OUT), c + half] } else if i == b.n { [c - half, s.u1(OUT)] } else { [c - half, c + half] };
        k.bx(s, "Stone", v, [0.0, OUT], [z0, tip], "kbt");
        // a slim blade up the middle of each
        if near && i > 0 && i < b.n { k.bx(s, "Stone", [c - 0.15, c + 0.15], [OUT, OUT + 0.05], [z0, tip], "kbt") }
    }
}

// ------------------------------------------------------------------------------------------------------------ the street
/// The base over the whole lot: openings two floors high in cut stone, square windows over them, a course; on a tall one more
/// floors of the same wall over that. Closed by a parapet. Returns where what stands on it begins.
fn foot(k: &mut Kit, q: [f64; 4], base: i32, wing: bool) -> f64 {
    let ss = sides(&block(q, 0.0));
    let (low, top) = (LOW.min(base), k.z(base));
    for s in &ss { front(k, s, low, base, wing) }
    let y0 = top + if base > LOW { 0.05 } else { -0.29 };
    // (the windows over the street stand in strips, as on the slab; the course that a wing ends with runs across them)
    if base > 2 { for s in &ss {
        let z = [k.z(2) + 0.10, y0];
        k.windows(s, &Grid { mat: "Stone", u: s.span(0.0), z, cols: &pairs(s, wing), rows: &k.rows(2, base, SILL, HEAD - 0.1), win: &window(k), apron: "Panel", ..GRID });
        ribs(k, s, z, wing, portal_top(k, base));
    } }
    if base > LOW { k.ledge(&ss, "Stone", k.z(LOW) - 0.29, 0.0, &[[0.14, 0.12], [0.22, 0.28]]); }
    let y = k.ledge(&ss, "Cap", y0, 0.0, &[[0.14, 0.12], [0.22, 0.28]]);
    k.roof(&block(q, 0.0), top, y - top + 0.75, "Stone", "Cap", "Roof", true);
    top
}
fn window(k: &Kit) -> Win<'static> { Win { panes: Panes::One, frame: "Frame", deep: 0.26, bar: k.m.pick(0.08, 0.08, 0.0), ..WIN } }
/// how wide the main doorway is, stone and all
const DOOR: f64 = 6.8;
/// The openings of the base, about two bays of the slab wide each, and where the main doorway stands between them.
fn openings(s: &Side, wing: bool) -> (Vec<V2>, Option<V2>) {
    let (e, pier) = (cl(s.l * 0.05, 0.55, 1.4), 1.25);
    let some = |a: f64, b: f64, odd: bool| -> Vec<V2> {
        let each = b - a + pier;
        let mut n = (each / 4.35).round().max(1.0) as usize;
        if odd && n % 2 == 0 { n = if each / (n + 1) as f64 > 3.5 { n + 1 } else { n - 1 } }
        let w = each / n as f64;
        (0..n).map(|i| [a + w * i as f64, a + w * (i + 1) as f64 - pier]).collect()
    };
    if wing || !s.main() || s.l < 13.0 { return (some(e, s.l - e, s.main()), None) }
    let (c, half) = (s.l / 2.0, (DOOR / 2.0).min(s.l * 0.2));
    let mut v = some(e, c - half - 0.45, false);
    v.extend(some(c + half + 0.45, s.l - e, false));
    (v, Some([c - half, c + half]))
}
/// The same for the floors over them: two over the doorway.
fn upper(s: &Side, wing: bool) -> Vec<V2> {
    let (mut v, door) = openings(s, wing);
    if let Some([a, b]) = door { let i = v.len() / 2; let c = (a + b) / 2.0; v.insert(i, [c + 0.62, b - 0.15]); v.insert(i, [a + 0.15, c - 0.62]) }
    v
}
/// how high the main doorway stands: past the roof of a low base, under the windows of a high one
fn portal_top(k: &Kit, base: i32) -> f64 { k.z(LOW) + if base > LOW { 0.74 } else { 1.8 } }
/// flat piers over those of the street, from course to course
fn ribs(k: &mut Kit, s: &Side, z: V2, wing: bool, over: f64) {
    let (c, o, door) = (upper(s, wing), 0.14, openings(s, wing).1.unwrap_or([0.0; 2]));
    let mut x = s.u0(o);
    let end = s.u1(o);
    for h in c.iter().chain([&[end, end]]) {
        // (the one over the doorway starts there)
        let z = [if x > door[0] && h[0] < door[1] { over.min(z[1]) } else { z[0] }, z[1]];
        k.pier(s, "Stone", [x, if h[0] > s.l { end } else { h[0] }], [0.0, o], z, false);
        x = h[1];
    }
}
/// the windows over them, by twos
fn pairs(s: &Side, wing: bool) -> Vec<V2> { upper(s, wing).iter().flat_map(|c| { let m = (c[1] - c[0] - 0.5) / 2.0; if m < 0.7 { vec![*c] } else { let m = m.min(1.35); let o = (c[0] + c[1]) / 2.0; vec![[o - 0.25 - m, o - 0.25], [o + 0.25, o + 0.25 + m]] } }).collect() }
fn front(k: &mut Kit, s: &Side, low: i32, base: i32, wing: bool) {
    let (cols, way) = openings(s, wing);
    let u = s.span(0.0);
    let two = k.z(low.min(2));
    let head = two - 0.55;
    let shop_top = GH - 0.55;
    let mid = if s.main() && way.is_none() { cols.len() / 2 } else { usize::MAX };
    let deep = 0.45;
    if !s.street() {
        let mut rows = vec![[1.1, GH - 0.9]];
        rows.extend(k.rows(1, low.min(2), SILL, HEAD));
        k.windows(s, &Grid { mat: "Stone", u, z: [0.0, two], cols: &pairs(s, wing), rows: &rows, win: &window(k), ..GRID });
    } else {
        let holes: Vec<Hole> = cols.iter().map(|c| hole(*c, 0.0, head)).collect();
        let win = Win { panes: Panes::Leaves(3), frame: "Bronze", bar: 0.09, ..WIN };
        let mut rows = vec![[0.0, shop_top]];
        if low > 1 { rows.push([GH + 0.35, head]) }
        k.tall(s, &Tall { mat: "Stone", back: "Bronze", u, z: [0.0, two], w: 0.0, deep, low: shop_top, win: &win }, &holes, &rows);
        for (i, h) in holes.iter().enumerate() {
            if !k.m.mid() { continue }
            k.cheeks(s, "Stone", h.u, [-deep, 0.0], [0.0, shop_top]);
            if i == mid {
                k.quad(s, "Bronze", h.u, [0.0, shop_top], -deep);
                k.doorway(s, h.mid(), (h.w() / 2.0 - 0.12).min(1.7), -deep, 4.2, 0.24, "Bronze");
            } else { k.shop(s, &hole(h.u, 0.0, shop_top), 0.0, "Stone", &Shop { frame: "Bronze", foot: "Foot", board: "Board", awning: "", deep, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
        }
        if !k.m.mid() && s.main() && way.is_none() { let p = s.p(s.l / 2.0, 0.0); k.info.doors.push(p) }
        // a dark plinth under the piers
        if k.m.mid() { let mut x = s.u0(0.06); let end = s.u1(0.06); for h in cols.iter().chain([&[end, end]]) { k.bx(s, "Foot", [x, h[0]], [0.0, 0.06], [0.0, 0.7], "kb"); x = h[1] } }
    }
    if low > 1 {
        k.quad(s, "Stone", u, [two - 0.12, two + 0.10], 0.05);
        if k.m.mid() { k.strip(s, "Stone", None, 0.0, 0.05, two + 0.10, true) }
    }
    if let Some(c) = way { portal(k, s, c, portal_top(k, base)) }
}
/// The main doorway, three floors high: it stands before the wall, two blades of stone under a stone head, and between them
/// bronze: doors under a canopy, a tall window behind a grille, a carved panel.
fn portal(k: &mut Kit, s: &Side, c: V2, top: f64) {
    let (o, t) = (0.72, (c[1] - c[0]) * 0.165);
    let (v, m) = ([c[0] + t, c[1] - t], (c[0] + c[1]) / 2.0);
    let (door, sill, head, lid) = (3.75, 4.55, top - 4.6, top - 1.35);
    let (near, mid) = (k.m.near(), k.m.mid());
    for (u, i) in [([c[0], v[0]], [v[0], v[0] + 0.32]), ([v[1], c[1]], [v[1] - 0.32, v[1]])] {
        k.bx(s, "Stone", u, [0.0, o], [0.0, top], "kb");
        if mid { k.bx(s, "Stone", i, [0.0, o - 0.30], [0.0, lid], "kb"); k.bx(s, "Foot", [u[0] - 0.04, u[1] + 0.04], [0.0, o + 0.04], [0.0, 0.7], "kb") }
        k.bx(s, "Stone", u, [-0.5, 0.0], [top - 1.9, top], "bf");
    }
    // the head: a lintel, and a lower one in front of it
    k.bx(s, "Stone", v, [-0.5, o - 0.10], [lid, top - 0.32], "");
    if near { for i in 0..9 { let w = (v[1] - v[0]) / 9.0; let x = v[0] + w * (i as f64 + 0.5); k.bx(s, "Stone", [x - w * 0.30, x + w * 0.30], [o - 0.10, o - 0.03], [lid + 0.22, top - 0.55], "kb") } }
    let v = if mid { [v[0] + 0.32, v[1] - 0.32] } else { v };
    // the doors, and what is between them and the window
    k.quad(s, "Bronze", v, [0.0, sill], 0.05);
    if mid { k.doorway(s, m, (v[1] - v[0]) / 2.0 - 0.12, 0.05, door, 0.16, "Bronze") } else { let p = s.p(m, 0.0); k.info.doors.push(p) }
    if mid { k.marquee(s, [c[0] + t * 0.45, c[1] - t * 0.45], o - 0.16, door, 1.0, 0.44, "Bronze") }
    // the window and its grille
    k.pane(s, "Glass", v, [sill, head], 0.06, 0.0);
    if mid { for i in 0..=4 { let x = v[0] + 0.06 + (v[1] - v[0] - 0.12) * i as f64 / 4.0; let u = [x - 0.06, x + 0.06]; if near { k.bx(s, "Bronze", u, [0.06, 0.24], [sill, head], "kbt") } else { k.quad(s, "Bronze", u, [sill, head], 0.12) } } }
    if near { for i in 0..=3 { let y = sill + (head - sill) * i as f64 / 3.0; k.bx(s, "Bronze", v, [0.06, 0.18], [y - 0.07, y + 0.07], "k") } }
    // the carved panel: a sun that rises over the window
    k.quad(s, "Relief", v, [head, lid], 0.10);
    if near {
        for z in [[head, head + 0.22], [lid - 0.18, lid]] { k.bx(s, "Relief", v, [0.10, 0.30], z, "k") }
        let (r, y) = ((v[1] - v[0]) / 2.0 - 0.10, head + 0.22);
        let n = 11;
        for i in 0..n {
            let a = std::f64::consts::PI * (i as f64 + 0.5) / n as f64;
            let far = (r / a.cos().abs().max(1e-6)).min((lid - 0.26 - y) / a.sin()) - 0.04;
            let far = if i % 2 == 0 { far } else { far * 0.78 };
            k.beam(s.at(m + a.cos() * 0.62, 0.12, y + a.sin() * 0.62), s.at(m + a.cos() * far, 0.12, y + a.sin() * far), 0.15, "Relief");
        }
        let p: Vec<V2> = (0..=8).map(|i| { let a = std::f64::consts::PI * i as f64 / 8.0; [m + a.cos() * 0.66, y + a.sin() * 0.66] }).collect();
        k.m.poly("Relief", &p.iter().map(|p| s.at(p[0], 0.26, p[1])).collect::<Vec<_>>());
        for q in p.windows(2) { k.m.quad("Relief", s.at(q[1][0], 0.26, q[1][1]), s.at(q[0][0], 0.26, q[0][1]), s.at(q[0][0], 0.10, q[0][1]), s.at(q[1][0], 0.10, q[1][1])) }
    }
}

// ------------------------------------------------------------------------------------------------------------ the wing
/// A plain block of the same building: the base, the wall, a parapet.
fn wing(k: &mut Kit, plot: [f64; 4], along: bool, long: f64, wide: f64, n: i32) {
    let base = LOW.min(n);
    k.foot(base);
    let z = foot(k, plot, base, true);
    k.area(&block(plot, 0.0), base);
    if n > base {
        let (a, b) = (long - 0.75, wide - 0.75);
        let q = if along { [-a, -b, a, b] } else { [-b, -a, b, a] };
        let ring = block(q, 0.0);
        for s in &sides(&ring) { wall(k, s, &Bays::fit(s.l, END), s.span(0.0), z, base..n, 1.5) }
        let end = k.z(n) + 1.5;
        deck(k, &ring, end);
        let r = grow(q, BACK - 0.10);
        k.info.trays.push(crate::Tray { x0: r[0], y0: r[1], x1: r[2], y1: r[3], z: end - SUNK + 0.02 });
        k.area(&ring, n - base);
    } else { let i = 0.6; k.info.trays.push(crate::Tray { x0: plot[0] + i, y0: plot[1] + i, x1: plot[2] - i, y1: plot[3] - i, z: k.z(n) + 0.02 }) }
    k.info.eaves = k.z(n);
}
