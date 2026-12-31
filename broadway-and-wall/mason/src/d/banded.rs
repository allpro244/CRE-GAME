//! BANDED GRANITE, after a tower on Seventh Avenue, New York, 1986: to every floor a band of pale stone and one of polished
//! granite with square windows in pairs, a dark base with a tall arch to go in by, and high in the middle of each front one
//! great arched window. Shapes: the arch in a pale crown; in a top that stands back; at the
//! head of a frame of the same bands from the base up.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::f64::consts::PI;

const GH: f64 = 5.2;
const FL: f64 = 3.7;
/// a window from its floor
const SILL: f64 = 0.85;
const HEAD: f64 = 2.95;
/// how far the pale bands, the base and the walls of the great windows stand in front of the granite
const BAND: f64 = 0.20;
const BASE: f64 = 0.28;
const SLAB: f64 = 0.55;
/// the legs of the tall arch
const LEG: f64 = 0.45;
/// solid wall at the corners, between two pairs of windows, and the post between the two
const END: f64 = 1.0;
const PIER: f64 = 1.25;
const POST: f64 = 0.36;
/// the stone ring round a great window, and the least wall outside it
const RING: f64 = 0.50;
const EDGE: f64 = 1.05;
/// a floor and a window of the game's glass
const ROOM: V2 = [1.6, 3.55];

/// A wall, or a third of a very long one, its pairs of windows, and whether it is the middle of its side.
struct Front { s: Side, pairs: Vec<V2>, mid: bool }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.6, lot.d / 2.0 - 0.6, lot.floors as i32);
    let base = match n { 0..=7 => 1, 8..=25 => 2, _ => 3 };
    k.foot(base);
    // the crown is as high as the great window in it
    let high = (n / 4).clamp(2, if n < 40 { 5 } else { 6 }).min(n - base - 1).max(1);
    let foot = n - high;
    let ring = block([-hw, -hd, hw, hd], 0.0);
    let f = fronts(&ring);
    let top = k.z(n) + 0.9;
    let want = (top - k.z(foot)) * 0.34 + EDGE;
    ground(&mut k, &f, lot.ground, base, want);
    let z0 = k.z(base) + 0.42;
    if lot.shape == 3 {
        for a in &f { bay(&mut k, a, want, [z0, top], base..n) }
        k.area(&ring, n);
        k.roof(&ring, top, 1.45, "Wall", "Cap", "Roof", false);
        return k.info;
    }
    let step = if lot.shape == 2 { n - high.max(n * 3 / 10) } else { n };
    let (zs, zf) = (k.z(step), k.z(foot));
    let mut low = z0;
    let mut r = ring.clone();
    if step < n {
        for a in &f { bands(&mut k, a, &a.pairs, [z0, zs], base..step) }
        let t = cornice(&mut k, &sides(&ring), zs - 0.2);
        k.roof(&ring, zs, t - zs + 0.7, "Wall", "Cap", "Roof", true);
        k.area(&ring, step);
        let set = cl(hw.min(hd) * 0.30, 1.3, 4.5);
        r = block([-hw + set, -hd + set, hw - set, hd - set], 0.0);
        low = zs;
    }
    let from = if step < n { step } else { base };
    for a in &fronts(&r) { crown(&mut k, a, want, [low, zf, top], from..foot, foot..n) }
    k.roof(&r, top, 1.45, "Wall", "Cap", "Roof", false);
    k.area(&r, if step < n { n - step } else { n });
    k.info
}
fn fronts(ring: &[V2]) -> Vec<Front> {
    let mut v = vec![];
    for s in sides(ring) {
        let n = if s.l > 90.0 { 3 } else { 1 };
        for i in 0..n { v.push(front(s.part(s.l * i as f64 / n as f64, s.l * (i + 1) as f64 / n as f64), i == n / 2)) }
    }
    v
}
/// The pairs of a front: an even number where there is room, so that a great window takes the place of the middle two.
fn front(s: Side, mid: bool) -> Front {
    let free = s.l - 2.0 * END + PIER;
    let n = if s.l < 17.0 { round_even(free / 5.0).max(1.0) } else { 2.0 * (free / 10.2).round().max(1.0) };
    let p = free / n;
    Front { pairs: (0..n as usize).map(|i| [END + p * i as f64, END + p * (i + 1) as f64 - PIER]).collect(), s, mid }
}
/// What stays of a front's windows, by whole pairs or single ones, beside a piece in its middle about `want` wide to either
/// side, and how wide exactly that piece is. On a narrow front it takes all but the corners.
fn beside(a: &Front, want: f64) -> (Vec<V2>, f64) {
    let (c, one) = (a.s.l / 2.0, split(&a.pairs, 2, POST));
    let free = |r: usize| if r == 0 { c - 0.45 } else { c - one[r - 1][1] - 0.65 };
    let off = |r: usize| (free(r) - want).abs() + if r % 2 == 1 { 0.8 } else { 0.0 } + if free(r) < 1.9 { 99.0 } else { 0.0 };
    let r = (0..=one.len() / 2).min_by(|a, b| off(*a).total_cmp(&off(*b))).unwrap();
    let side: Vec<V2> = one[..r].chunks(2).map(|q| [q[0][0], q[q.len() - 1][1]]).collect();
    (side.iter().copied().chain(side.iter().rev().map(|u| [a.s.l - u[1], a.s.l - u[0]])).collect(), free(r))
}
/// Floors of windows in polished granite, and between them the bands of pale stone.
fn bands(k: &mut Kit, a: &Front, pairs: &[V2], z: V2, floors: std::ops::Range<i32>) {
    let s = &a.s;
    let rows = k.rows(floors.start, floors.end, SILL, HEAD);
    let one: Vec<V2> = pairs.iter().flat_map(|u| if u[1] - u[0] > 2.7 { split(&[*u], 2, POST) } else { vec![*u] }).collect();
    let win = Win { panes: Panes::One, deep: 0.36, bar: 0.08, ..WIN };
    let was = k.m.l;
    // (the backs of a very large building are drawn as from further off)
    if k.lean == 2 && !s.street() { k.m.l = was.max(1) }
    k.grid(s, &Grid { mat: "Granite", u: s.span(0.0), z, cols: &one, rows: &rows, win: &win, ..GRID });
    k.m.l = was;
    // (from afar a band is as much higher as its lit upper edge and the sills on it look)
    let (mut y, more) = (z[0], k.m.pick(0.0, 0.0, 0.32));
    for r in rows.iter().copied().chain([[z[1] - more, z[1]]]) { if r[0] - y > 0.05 { k.steps(&[*s], "Wall", y, 0.0, &[[r[0] - y + more, BAND]]); } y = r[1] }
}
/// The banded floors `low` and over them the pale crown: openings all its floors high, and in the middle the great window.
/// `z`: the foot of the wall, of the crown, and the top.
fn crown(k: &mut Kit, a: &Front, want: f64, z: [f64; 3], low: std::ops::Range<i32>, floors: std::ops::Range<i32>) {
    let s = &a.s;
    let mut y = z[1];
    if !low.is_empty() { bands(k, a, &a.pairs, [z[0], z[1]], low); y = k.course(&[*s], "Wall", y, 0.40, 0.34) }
    let (cols, half) = beside(a, want);
    let rows: Vec<V2> = floors.clone().map(|f| [k.z(f) + if f == floors.start { 1.0 } else { 0.55 }, k.z(f) + 3.0]).collect();
    let win = Win { panes: Panes::One, deep: 0.36, bar: 0.08, ..WIN };
    k.grid(s, &Grid { u: s.span(0.0), z: [y, z[2]], cols: &cols, rows: &rows, win: &win, apron: "Cap", ..GRID });
    for c in cols.iter().filter(|c| c[1] - c[0] > 2.7) { let m = (c[0] + c[1]) / 2.0; k.pier(s, "Cap", [m - 0.13, m + 0.13], [-0.26, 0.05], [rows[0][0], rows[rows.len() - 1][1]], true) }
    let c = s.l / 2.0;
    let u = [c - half, c + half];
    let (z0, z1) = (y + 0.75, z[2] - RING - 0.45);
    let r = (half - EDGE).min((z1 - z0) * 0.40);
    let h = Hole { u: [c - r, c + r], z: [z0, z1], arch: r };
    slab(k, s, "Wall", u, [y, z[2]], SLAB, &h);
    great(k, s, &h, SLAB, "Wall", "Granite", "Glass", 0.50);
    let p = around(s, u, SLAB);
    let t = cornice(k, &p, z[2]);
    // over it the parapet is a block a step higher
    k.bx(s, "Wall", u, [-0.39, SLAB], [t, t + 1.35], "b");
    k.bx(s, "Cap", [u[0] - 0.08, u[1] + 0.08], [-0.45, SLAB + 0.08], [t + 1.35, t + 1.55], "");
}
/// A front whose middle stands in the frame of one tall arch from the base up. The bands run on through it and round its legs,
/// so that it is told by its shadow alone; at its head is the great window.
fn bay(k: &mut Kit, a: &Front, want: f64, z: V2, floors: std::ops::Range<i32>) {
    let s = &a.s;
    let (cols, half) = beside(a, want);
    let c = s.l / 2.0;
    let r = half - EDGE;
    let spring = z[1] + 0.95 - half; // (its head ends in the parapet, so that the roof stays level)
    // the great window begins on a sill of its floor, about as far under the springing as its arch is high
    let from = floors.clone().rev().find(|f| k.z(*f) + SILL <= spring - 0.9 * r).unwrap_or(floors.start);
    let mut low = [z[0], z[0] + 0.3];
    if from > floors.start {
        low = [k.z(from) - FL + HEAD, k.z(from) + SILL];
        // under it the windows of the rest, a little wider
        let (gap, free) = (PIER * 0.6, 2.0 * r - 0.9);
        let n = ((free + gap) / 5.6).round().max(1.0);
        let one = (free + gap) / n;
        let own = (0..n as usize).map(|i| c - free / 2.0 + one * i as f64).map(|u| [u, u + one - gap]);
        let (l, q) = cols.split_at(cols.len() / 2);
        let all: Vec<V2> = l.iter().copied().chain(own).chain(q.iter().copied()).collect();
        bands(k, a, &all, [z[0], k.z(from)], floors.start..from);
        // the legs of the arch: both stones once more, further out
        if k.m.mid() && s.street() { for u in [[c - half, c - r], [c + r, c + half]] {
            k.bx(s, "Granite", [u[0] + 0.10, u[1] - 0.10], [0.0, LEG - 0.12], [z[0], low[0]], "kbt");
            let mut y = z[0];
            for f in floors.start..from { let t = k.z(f) + SILL; k.bx(s, "Wall", u, [0.0, LEG], [y, t], "k"); y = k.z(f) + HEAD }
        } }
    }
    bands(k, a, &cols, [if from > floors.start { k.z(from) } else { z[0] }, z[1]], from..floors.end);
    let h = Hole { u: [c - r, c + r], z: [low[1], spring + r], arch: r };
    slab(k, s, "Wall", [c - half, c + half], [low[0], spring], SLAB, &hole(h.u, h.z[0], spring));
    ring(k, s, "Wall", c, [spring, spring], [r, half], [0.0, SLAB]);
    // (its glass lies in front of the bands, which run on behind it)
    great(k, s, &h, SLAB, "Wall", "Granite", "Glass", SLAB - BAND - 0.05);
    // the cornice, and the curved one that it dies into
    let big = half + 0.40;
    let at = (big * big - (z[1] - 0.35 - spring).powi(2)).max(0.0).sqrt() - 0.2;
    let (l, q) = (s.part(0.0, c - at), s.part(c + at, s.l));
    cornice(k, &[l, q], z[1]);
    ring(k, s, "Cap", c, [spring - 0.6, spring], [half - 0.05, big], [-0.40, SLAB + 0.28]);
    let n = k.m.pick(12, 6, 4);
    let back: Vec<V3> = (0..=n).map(|i| { let q = PI * i as f64 / n as f64; s.at(c + big * q.cos(), -0.40, (spring + big * q.sin()).max(z[1])) }).collect();
    k.m.poly("Wall", &back.into_iter().rev().collect::<Vec<_>>());
}
/// A wall that stands `w` out with one hole in it.
fn slab(k: &mut Kit, s: &Side, mat: &str, u: V2, z: V2, w: f64, h: &Hole) {
    k.panel(s, mat, u, z, w, &[*h]);
    if z[0] > 1.0 && k.m.mid() { k.strip(s, mat, Some(u), 0.0, w, z[0], false) }
    k.m.quad(mat, s.at(u[0], 0.0, z[0]), s.at(u[0], w, z[0]), s.at(u[0], w, z[1]), s.at(u[0], 0.0, z[1]));
    k.m.quad(mat, s.at(u[1], w, z[0]), s.at(u[1], 0.0, z[0]), s.at(u[1], 0.0, z[1]), s.at(u[1], w, z[1]));
}
/// A wall that steps out by `out` between u[0] and u[1]: its pieces, for what runs along it.
fn around(s: &Side, u: V2, out: f64) -> Vec<Side> {
    let mut v = vec![s.part(0.0, u[0])];
    v.extend(jut(s, u, out, 0.0));
    v.push(s.part(u[1], s.l));
    for (i, e) in [(0, 1), (1, 0), (3, 1), (4, 0)] { v[i].e[e] = -1.0 }
    v
}
/// A band round an arch, `r` from its middle and `w` out, on straight legs from z[0] up to the springing z[1].
fn ring(k: &mut Kit, s: &Side, mat: &str, c: f64, z: V2, r: V2, w: V2) {
    let n = k.m.pick(12, 6, 4);
    let line = |r: f64| -> Vec<V2> {
        let mut v: Vec<V2> = (0..=n).map(|i| { let q = PI * i as f64 / n as f64; [c - r * q.cos(), z[1] + r * q.sin()] }).collect();
        if z[1] - z[0] > 0.01 { v.insert(0, [c - r, z[0]]); v.push([c + r, z[0]]) }
        v
    };
    let (a, b) = (line(r[0]), line(r[1]));
    let deep = w[1] - w[0] > k.m.pick(0.02, 0.2, 0.4);
    for i in 0..a.len() - 1 {
        let q = |p: V2, w: f64| s.at(p[0], w, p[1]);
        k.m.quad(mat, q(a[i], w[1]), q(a[i + 1], w[1]), q(b[i + 1], w[1]), q(b[i], w[1]));
        if deep { k.m.quad(mat, q(b[i], w[0]), q(b[i], w[1]), q(b[i + 1], w[1]), q(b[i + 1], w[0])); }
        if deep && k.m.mid() { let o = if w[1] > 0.0 { w[0].max(0.0) } else { w[0] }; k.m.quad(mat, q(a[i], w[1]), q(a[i], o), q(a[i + 1], o), q(a[i + 1], w[1])) }
    }
}
/// What fills an arched hole in a wall `w` out: its sides, a ring of stone, glass with a room to every light, bars of bronze.
#[allow(clippy::too_many_arguments)]
fn great(k: &mut Kit, s: &Side, h: &Hole, w: f64, wall: &str, stone: &str, glass: &str, deep: f64) {
    let (r, c, z0) = (h.w() / 2.0, h.mid(), h.z[0]);
    let spring = h.z[1] - r;
    let n = k.m.pick(12, 6, 4);
    let arc: Vec<V2> = (0..=n).map(|i| { let q = PI * i as f64 / n as f64; [c - r * q.cos(), spring + r * q.sin()] }).collect();
    let back = w - if k.m.mid() { deep } else { 0.05 };
    if k.m.mid() {
        let mut p = vec![[h.u[0], z0]];
        p.extend(&arc);
        p.push([h.u[1], z0]);
        for p in p.windows(2) { let q = |i: usize, w: f64| s.at(p[i][0], w, p[i][1]); k.m.quad(wall, q(0, w), q(0, back), q(1, back), q(1, w)) }
        k.strip(s, wall, Some(h.u), back, w, z0, true);
    }
    let m = (2.0 * (r / 1.55).round()).max(2.0);
    let wide = |y: f64| if y > spring { (r * r - (y - spring).powi(2)).max(0.0).sqrt() } else { r };
    // the glass: one light after the other
    let floor = |z: f64| if z < GH { z / GH } else { 1.0 + (z - GH) / FL };
    let top = ROOM[1] * (k.n + 5) as f64;
    for f in 0..=floor(h.z[1]) as i32 {
        let (y0, y1) = (k.z(f).max(z0), k.z(f + 1).min(h.z[1]));
        if y1 - y0 < 0.05 { continue }
        let mut side = vec![[wide(y0), y0]];
        side.extend(arc.iter().filter(|p| p[0] > c && p[1] > y0 + 0.01 && p[1] < y1 - 0.01).map(|p| [p[0] - c, p[1]]).rev());
        side.push([wide(y1), y1]);
        let line: Vec<V2> = side.iter().copied().chain(side.iter().rev().map(|p| [-p[0], p[1]])).collect();
        let uv: Vec<V2> = line.iter().map(|p| [ROOM[0] * m * (p[0] + r) / (2.0 * r), ROOM[1] * f as f64 + 0.80 + 2.66 * (p[1] - y0) / (y1 - y0)]).collect();
        let q: Vec<V3> = line.iter().map(|p| s.at(c + p[0], back, p[1])).collect();
        k.m.poly_uv(glass, &q, &uv, [ROOM[0] * m, top]);
    }
    // the bars: uprights in front, a strong one at every floor and a light one between
    let t = k.m.pick(0.06, 0.08, 0.10);
    for i in 1..m as i32 {
        let x = -r + h.w() * i as f64 / m;
        let y = spring + (r * r - (x.abs() + t).powi(2)).max(0.0).sqrt();
        if k.m.near() { k.bx(s, "Metal", [c + x - t, c + x + t], [back, back + 0.14], [z0, y], "bkt") } else { k.quad(s, "Metal", [c + x - t, c + x + t], [z0, y], back + 0.04) }
    }
    for f in 1..2 * floors_to(h.z[1]) {
        let (y, whole) = (if f % 2 == 0 { k.z(f / 2) } else { k.z(f / 2) + if f < 2 { GH / 2.0 } else { FL / 2.0 } }, f % 2 == 0);
        if y < z0 + 0.6 || y > h.z[1] - 0.5 { continue }
        if !whole && k.m.l == 2 { continue }
        let t = if whole { t * 1.6 } else { t * 0.8 };
        k.quad(s, "Metal", [c - wide(y + t), c + wide(y + t)], [y - t, y + t], back + 0.03);
    }
    if k.m.near() { ring(k, s, "Metal", c, [z0, spring], [r - 0.12, r], [back, back + 0.05]) }
    if stone.is_empty() { return }
    ring(k, s, stone, c, [z0, spring], [r, r + RING], [w, w + k.m.pick(0.12, 0.05, 0.03)]);
    if k.m.mid() { k.bx(s, "Cap", [c - 0.42, c + 0.42], [w, w + 0.30], [h.z[1] - 0.12, h.z[1] + RING + 0.22], "kb") }
    if z0 > 0.5 { k.bx(s, "Cap", [h.u[0] - RING - 0.12, h.u[1] + RING + 0.12], [w, w + 0.28], [z0 - 0.32, z0], "k") }
}
/// how many floors there are up to a height
fn floors_to(z: f64) -> i32 { ((z - GH) / FL).ceil() as i32 + 1 }
fn cornice(k: &mut Kit, ss: &[Side], z: f64) -> f64 { k.steps(ss, "Cap", z - 0.35, 0.0, &[[0.30, 0.20], [0.30, 0.46], [0.18, 0.60]]) }

/// The base: dark granite with a tall round arch in the middle to go in by, and beside it windows two floors high, shops, or
/// an arcade in place of both.
fn ground(k: &mut Kit, f: &[Front], kind: u8, base: i32, want: f64) {
    let (up, tall) = (k.z(base), base.min(2));
    let head = k.z(tall) - 0.75;
    let win = Win { panes: Panes::Leaves(2), deep: 0.3, bar: 0.09, frame: "Metal", ..WIN };
    let hall = Win { panes: Panes::Tee(4), deep: 0.45, glass: "Shop", ..win };
    let shop = Shop { frame: "Metal", awning: "Awning", deep: 0.40, ..SHOP };
    // (the doors of the house first: the game takes the first for the main one)
    let mut order: Vec<&Front> = f.iter().collect();
    order.sort_by_key(|a| !a.s.main() || !a.mid);
    for a in order {
        let (s, c, n) = (&a.s, a.s.l / 2.0, a.pairs.len());
        let first = s.main() && a.mid;
        // (a narrow front has its shop beside the door, and no arch)
        let slim = kind == 2 && first && s.l < 13.0;
        let gate = first && kind != 3 && !slim;
        let (cols, half) = if gate { beside(a, if kind == 2 { 2.9 } else { want }) } else { (a.pairs.clone(), 0.0) };
        let (span, g) = (s.span(BASE), [c - half, c + half]);
        if gate {
            let r = (half - EDGE + 0.15).min((up - 1.0) * 0.42).min(3.6);
            let h = Hole { u: [c - r, c + r], z: [0.0, up - 0.95], arch: r };
            slab(k, s, "Base", g, [0.0, up], SLAB, &h);
            great(k, s, &h, SLAB, "Base", "Wall", "Shop", 1.0);
            let d = r.min(1.3);
            k.door(s, [c - d, c + d], 0.0, 2.8, SLAB - 0.85, "Metal", "Shop", 2);
            if k.m.near() { k.lamps(s, &[c - r - RING - 0.35, c + r + RING + 0.35], SLAB, 2.3) }
        }
        // (the wall stops at the gate, which is deeper than it)
        for u in if gate { vec![[span[0], g[0]], [g[1], span[1]]] } else { vec![span] } {
            let cols: Vec<V2> = cols.iter().copied().filter(|q| q[0] > u[0] && q[1] < u[1]).collect();
            let upper = |k: &mut Kit, z: f64, rows: &[V2], win: &Win| k.grid(s, &Grid { mat: "Base", u, z: [z, up], w: BASE, cols: &cols, rows, win, ..GRID });
            if !s.street() {
                let mut rows = vec![[1.0, GH - 0.8]];
                rows.extend(k.rows(1, base, 0.8, 2.9));
                upper(k, 0.0, &rows, &win);
            } else if kind == 1 {
                let mut rows = vec![[0.7, head]];
                rows.extend(k.rows(tall, base, 0.8, 2.9));
                upper(k, 0.0, &rows, &hall);
            } else if kind == 2 {
                if slim {
                    k.street(&[*s], &Street { bay: (s.l - 2.0 * END + PIER) / n as f64, pier: PIER, end: END, head: 0.7, shop: &shop, entry: Entry { wide: 1.8, frame: "Metal", stone: "Wall", ..ENTRY }, win: &win, ..STREET }, GH, BASE);
                } else {
                    let holes: Vec<Hole> = cols.iter().map(|c| hole(*c, 0.0, GH - 0.7)).collect();
                    k.panel(s, "Base", u, [0.0, GH], BASE, &holes);
                    for (i, h) in holes.iter().enumerate() { k.shop(s, h, BASE, "Base", &shop, Some(if h.w() < 2.6 { 0.5 } else if i % 2 == 0 { 0.2 } else { 0.8 })) }
                }
                if base > 1 { let rows = k.rows(1, base, 0.8, 2.9); upper(k, GH, &rows, &win) }
            } else {
                let holes: Vec<Hole> = cols.iter().map(|c| Hole { u: *c, z: [0.0, head], arch: (c[1] - c[0]) / 2.0 }).collect();
                k.panel(s, "Base", u, [0.0, k.z(tall)], BASE, &holes);
                for (i, h) in holes.iter().enumerate() {
                    great(k, s, h, BASE, "Base", "Wall", "Shop", 0.9);
                    if first && (2 * i + 1).abs_diff(n) <= 1 { k.door(s, [h.mid() - 1.1, h.mid() + 1.1], 0.0, 2.7, BASE - 0.75, "Metal", "Shop", 2) }
                }
                if base > tall { let rows = k.rows(tall, base, 0.8, 2.9); let z = k.z(tall); upper(k, z, &rows, &win) }
            }
        }
        let o = s.out(BASE);
        let ss = if gate { around(&o, [g[0] - span[0], g[1] - span[0]], SLAB - BASE) } else { vec![o] };
        k.steps(&ss, "Wall", up, 0.0, &[[0.42, 0.20]]);
        // (and what lies between it and the wall over it)
        k.strip(s, "Wall", None, -0.05, BASE, up + 0.42, true);
        if gate { k.strip(s, "Wall", Some(g), BASE, SLAB, up + 0.42, true) }
    }
}
