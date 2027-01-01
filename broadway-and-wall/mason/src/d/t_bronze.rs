//! BRONZE STEPS, after 270 Park Avenue, New York, 2025: a slab of bronze fins and glass that stands on fans of strong columns
//! and climbs in a few wide steps at its two narrow ends, up to a tall flat top. The long sides are one calm wall from end to
//! end. One shape, one street level.
//! `Lot::under`: a wing of it, the same street level and the same wall, flat on top (for the other leg of an L).
use crate::curtain::*;
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 8.0;
const FL: f64 = 3.7;
/// the floors of the street level, a wing's as well
const LOW: i32 = 3;
/// from fin to fin; every fourth one is a column
const PANE: f64 = 1.5;
const EACH: usize = 4;
/// the edge of a step's roof, and how deep the last roof lies inside its screen
const EDGE: f64 = 1.2;
const SUNK: f64 = 2.0;
/// the beam that lies on the fans
const BEAM: f64 = 1.5;
/// a fin: half as wide, how far it stands out; a column; the clear glass of a floor
const FIN: V2 = [0.07, 0.22];
const COL: V2 = [0.24, 0.34];
const LIGHT: V2 = [0.60, 3.12];

/// The slab: half its length and half its width, which way it lies, its fins along and across.
struct Slab { along: bool, a: f64, b: f64, na: usize, nb: usize }
/// One of its steps: how many fins each end stands back from the ends of the lowest, its highest floor.
#[derive(Clone, Copy)]
struct Step { back: usize, top: i32 }
impl Slab {
    fn fin(&self) -> f64 { 2.0 * self.a / self.na as f64 }
    fn plan(&self, back: usize) -> [f64; 4] { let a = self.a - back as f64 * self.fin(); if self.along { [-a, -self.b, a, self.b] } else { [-self.b, -a, self.b, a] } }
    fn end(&self, s: &Side) -> bool { (s.o[0].abs() > 0.5) == self.along }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.60, lot.d / 2.0 - 0.60, lot.floors as i32);
    let along = hw >= hd;
    let (a, b) = if along { (hw, hd) } else { (hd, hw) };
    let base = LOW.min(n);
    let (l, w, h) = (2.0 * a, 2.0 * b, k.z(n));

    // how many steps, how many fins each end of one stands back, how high each is (longer from the top down)
    let room = ((l - (w * 0.55).max(12.0)) / (4.0 * PANE)).floor() as usize;
    let count = if lot.under { 0 } else { (if n <= 40 || h < 2.5 * w { 1 } else if n <= 70 || h < 4.3 * w { 2 } else { 3 }).min(room.max(1)) };
    let fins = if l > 62.0 { 3 } else { 2 };
    let cut = fins * count;
    let na = 2 * cut + EACH * ((l / PANE - 2.0 * cut as f64) / EACH as f64).round().max(1.0) as usize;
    let t = Slab { along, a, b, na, nb: EACH * (w / (EACH as f64 * PANE)).round().max(1.0) as usize };
    const LONGER: [f64; 3] = [1.0, 1.43, 2.04];
    let all: f64 = LONGER[..count].iter().sum();
    let one = (n as f64 * 0.295 / all.max(1.0)).min(cl(n as f64 * 0.2, 4.0, 5.0 + 0.10 * w));
    let mut p = vec![Step { back: cut, top: n }];
    for i in 0..count { p.push(Step { back: p[i].back - fins, top: p[i].top - (one * LONGER[i]).round().max(3.0) as i32 }) }

    street(&mut k, &t, base);
    // how high the screen round the last roof is
    let crown = if lot.under { EDGE } else { cl(w * 0.22, 4.4, 12.0) };
    // the walls, from one step's roof to the next: every stretch goes from corner to corner, so the long side is one wall
    for (i, s) in p.iter().enumerate() {
        let ring = block(t.plan(s.back), 0.0);
        let (first, z) = (i == 0, k.z(s.top));
        let high = if first { crown } else { EDGE };
        let from = p.get(i + 1).map_or(base, |q| q.top);
        // (the roof of a lower step is only what lies past the ends of the next one; between them the wall goes on)
        let past = if first { usize::MAX } else { p[i - 1].back - s.back };
        for e in &sides(&ring) {
            let n = if t.end(e) { t.nb } else { t.na - 2 * s.back };
            wall(&mut k, e, n, from..s.top);
            top(&mut k, e, n, if t.end(e) { usize::MAX } else { past }, z, high, first);
        }
        if first { let sunk = SUNK.min(high - 0.1); for e in &sides(&ring) { k.quad(e, "Screen", e.span(0.0), [z, z + high - sunk], 0.0) } k.roof(&ring, z + high - 0.05 - sunk, sunk, "Screen", "Bronze", "Roof", false) } else {
            let (q, u) = (t.plan(s.back), t.plan(p[i - 1].back));
            for r in if t.along { [[q[0], q[1], u[0], q[3]], [u[2], q[1], q[2], q[3]]] } else { [[q[0], q[1], q[2], u[1]], [q[0], u[3], q[2], q[3]]] } {
                let ring = block(r, 0.0);
                k.m.poly_uv("Roof", &ring.iter().map(|q| at(*q, z)).collect::<Vec<_>>(), &ring, [0.0; 2]);
            }
        }
        k.area(&ring, s.top - if i + 1 == p.len() { 0 } else { from });
    }
    k.info.eaves = k.z(n);
    k.info
}
/// Some floors of a wall with `n` gaps between its fins: glass and dark metal behind upright fins, a column at each corner
/// and at every fourth fin from the middle.
fn wall(k: &mut Kit, s: &Side, n: usize, f: Range<i32>) {
    let (z0, z1, near, far) = (k.z(f.start), k.z(f.end), k.m.near(), k.m.l == 2);
    if f.is_empty() { return }
    // (from afar the bands are as much higher as the thin fins cover, which are not drawn there)
    let [low, high] = if far { [LIGHT[0] + 0.08, LIGHT[1] - 0.08] } else { LIGHT };
    let rows = k.rows(f.start, f.end, low, high);
    let (g, room) = (k.m.pick(-0.10, -0.10, -0.02), 3.55);
    let (a, b) = (s.span(g), 1.6 * (3 + n) as f64);
    let long = [1.6 * (3 + 2 * n) as f64, room * (k.n + 6) as f64];
    let x = |u: f64| b + 1.6 * n as f64 * u / s.l;
    let sheet = |k: &mut Kit, z: V2, v: V2| k.m.quad_uv("Glass", s.at(a[0], g, z[0]), s.at(a[1], g, z[0]), s.at(a[1], g, z[1]), s.at(a[0], g, z[1]), [[x(a[0]), v[0]], [x(a[1]), v[0]], [x(a[1]), v[1]], [x(a[0]), v[1]]], long);
    if near { for (i, r) in rows.iter().enumerate() { let v = (f.start + i as i32) as f64 * room; sheet(k, [r[0] - 0.12, r[1] + 0.05], [v + 0.80, v + 3.46]) } }
    else { sheet(k, [rows[0][0] - 0.1, rows[rows.len() - 1][1] + 0.05], [f.start as f64 * room + 0.80, (f.end - 1) as f64 * room + 3.46]) }
    let u = s.span(0.0);
    for i in 0..=rows.len() {
        let q = [if i == 0 { z0 } else { rows[i - 1][1] }, if i == rows.len() { z1 } else { rows[i][0] }];
        k.quad(s, if far { "PanelF" } else { "Panel" }, u, q, 0.0);
        if k.m.mid() && i < rows.len() { k.strip(s, "Panel", None, g, 0.0, q[1], true) }
        if near {
            if i > 0 { k.strip(s, "Panel", None, g - 0.04, 0.0, q[0], false) }
            // (a thin line of bronze over and under the glass, and a rail across it)
            for (y, on) in [(q[0], i > 0), (q[1] - 0.07, i < rows.len())] { if on { k.quad(s, "Bronze", u, [y, y + 0.07], 0.02) } }
            if i < rows.len() { let y = rows[i][0] + 0.75; k.quad(s, "Panel", u, [y - 0.03, y + 0.03], g + 0.04) }
        }
    }
    fins(k, s, n, usize::MAX, [z0, z1]);
}
/// The fins of a wall and its columns, `past` of them from either end.
fn fins(k: &mut Kit, s: &Side, n: usize, past: usize, z: V2) {
    for i in (0..=n).filter(|i| *i < past || n - *i < past) {
        let (c, last, column) = (s.l * i as f64 / n as f64, i == 0 || i == n, (i as i32 - n as i32 / 2) % EACH as i32 == 0);
        let [h, o] = if last || column { COL } else { FIN };
        let v = if i == 0 { [s.u0(o), h * 2.0] } else if last { [s.l - h * 2.0, s.u1(o)] } else { [c - h, c + h] };
        if k.m.l < 2 { k.bx(s, "Bronze", v, [-0.10, o], z, "kbt") }
        else if last { k.quad(s, "Bronze", v, z, o); let x = if i == 0 { v[1] } else { v[0] }; k.m.poly("Bronze", &if i == 0 { [s.at(x, o, z[0]), s.at(x, 0.0, z[0]), s.at(x, 0.0, z[1]), s.at(x, o, z[1])] } else { [s.at(x, 0.0, z[0]), s.at(x, o, z[0]), s.at(x, o, z[1]), s.at(x, 0.0, z[1])] }) }
        // (from afar a plate, as much wider than the fin as its side shows)
        else { let h = if column { 0.42 } else { 0.21 }; k.quad(s, "BronzeF", [c - h, c + h], z, 0.04) }
    }
}
/// The edge of a roof `high` over it: the fins of the wall go on, before a screen of metal, under one flat rail.
/// `past`: so many gaps from either end only.
fn top(k: &mut Kit, s: &Side, n: usize, past: usize, z: f64, high: f64, last: bool) {
    let rail = if last { 0.6f64.min(high * 0.4) } else { 0.24 };
    fins(k, s, n, past, [z, z + high - rail]);
    if !last {
        let (o, t, y, u) = (COL[1] + 0.04, 0.24, z + high, s.l * past.min(n) as f64 / n as f64);
        let two = |w: f64| if past < n { vec![[s.u0(w), u], [s.l - u, s.u1(w)]] } else { vec![s.span(w)] };
        for a in two(0.0) { k.quad(s, "Screen", a, [z, y - rail], 0.0) }
        for a in two(-t) { k.m.quad("Screen", s.at(a[1], -t, z), s.at(a[0], -t, z), s.at(a[0], -t, y), s.at(a[1], -t, y)) }
        for (a, b) in two(o).into_iter().zip(two(-t)) {
            k.quad(s, "Bronze", a, [y - rail, y], o);
            k.m.quad("Bronze", s.at(a[0], o, y), s.at(a[1], o, y), s.at(b[1], -t, y), s.at(b[0], -t, y));
            if k.m.mid() { k.m.quad("Bronze", s.at(a[1], o, y - rail), s.at(a[0], o, y - rail), s.at(a[0], 0.0, y - rail), s.at(a[1], 0.0, y - rail)) }
        }
        return;
    }
    // (the shadow between the last windows and the screen)
    if last && high > 3.0 { k.quad(s, "Slot", s.span(0.02), [z + 0.3, z + 1.0], 0.02) }
    let o = COL[1] + 0.04;
    k.quad(s, "Bronze", s.span(o), [z + high - rail, z + high], o);
    k.strip(s, "Bronze", None, -0.4, o, z + high, true);
    if k.m.mid() { k.strip(s, "Bronze", None, 0.0, o, z + high - rail, false) }
}

// ------------------------------------------------------------------------------------------------------------ the street
/// The street level: a glass hall that stands back all round, and the slab over it on fans of columns.
fn street(k: &mut Kit, t: &Slab, base: i32) {
    let q = t.plan(0);
    let (top, slim) = (k.z(base), 2.0 * t.b);
    let ring = block(q, 0.0);
    let back = cl(slim * 0.12, 1.3, 4.2);
    let b = Foot { stone: "Bronze", metal: "Bronze", bay: 3.4, pier: 0.22, head: 0.9, column: "Bronze", ceiling: "Soffit", pave: "Foot", apron: "Panel",
        door: Entry { wide: 2.8, head: 1.6, frame: "Bronze", glass: "Lobby", cover: if back > 2.4 && t.a > 9.0 { Cover::Metal("Bronze") } else { Cover::None }, ..ENTRY }, ..FOOT };
    foot(k, &block(grow(q, -back), 0.0), Corner::default(), &b, 1, base, 0.0);
    k.m.poly("Soffit", &ring.iter().rev().map(|p| at(*p, top - BEAM)).collect::<Vec<_>>());
    k.m.poly("Foot", &ring.iter().map(|p| at(*p, 0.03)).collect::<Vec<_>>());
    let o = COL[1];
    for s in &sides(&ring) {
        k.quad(s, "Bronze", s.span(o), [top - BEAM, top], o);
        k.strip(s, "Bronze", None, 0.0, o, top, true);
        k.strip(s, "Bronze", None, 0.0, o, top - BEAM, false);
        fans(k, s, top - BEAM);
    }
}
/// The fans under one side: each gathers three or five columns to one foot.
fn fans(k: &mut Kit, s: &Side, top: f64) {
    // (always a gap in the middle, for the door)
    let n = 2 * (s.l / 26.0).round().max(1.0) as usize;
    let wide = s.l / n as f64;
    let arms = if wide > 11.0 { 5 } else if wide > 5.0 { 3 } else { 2 };
    let t = cl(wide * 0.062, 0.62, 0.95);
    let w = -t / 2.0 + 0.10;
    let e = t / 2.0;
    for i in 0..n {
        let c = wide * (i as f64 + 0.5);
        for j in 0..arms {
            let u = (wide * (i as f64 + j as f64 / (arms - 1) as f64)).clamp(e, s.l - e);
            // (the feet stand a little apart, so that the fan is broad where it meets the ground)
            let f = c + (u - c) * 0.09;
            if k.m.l < 2 { k.beam(s.at(f, w, 0.35), s.at(u, w, top + 0.05), t, "Bronze") }
            else { let (w, h) = (w + e, t * 0.55); let q = [s.at(f - h, w, 0.0), s.at(f + h, w, 0.0), s.at(u + h, w, top), s.at(u - h, w, top)]; k.m.quad("Bronze", q[0], q[1], q[2], q[3]); k.m.quad("Bronze", q[1], q[0], q[3], q[2]) }
        }
        if k.m.mid() { k.bx(s, "Foot", [c - wide * 0.045 - t * 0.75, c + wide * 0.045 + t * 0.75], [w - t * 0.7, w + t * 0.7], [0.0, 0.5], "b") }
    }
}
