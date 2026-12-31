//! COPPER SPIRE TOWER, after 40 Wall Street, New York, 1930: a block of pale brick on a limestone base that fills its lot for
//! the lower third, steps in at other heights on other sides as the law of 1916 had it, and goes up as one broad shaft, a little
//! narrower for its last quarter (a low one is a block nearly to its roof, with two shallow steps high up). Its last floors are limestone, with a Gothic gable on every side, under a steep roof of weathered copper.
//! Shapes: a pyramid with a lantern; a hipped roof with a flat ridge; a stepped crown of eight sides under a low copper cap.
use crate::kit::*;
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.6;
const FL: f64 = 3.6;
/// the walls stand this far inside the lot
const IN: f64 = 0.40;
/// from the middle of one pier to the next, about; and the solid wall outside the first bay
const PITCH: f64 = 3.35;
const END: f64 = 0.55;
/// a window over its floor
const SILL: f64 = 0.80;
const HEAD: f64 = 2.92;
/// how far the brick between two floors and the glass stand behind the piers
const BACK: f64 = 0.14;
const DEEP: f64 = 0.33;

/// how far the shaft steps in all round near its top: less than what is solid outside its last windows, so that they stay in line
const TUCK: f64 = 0.92;

/// One stage: its plan, its bays across and back, its first floor and the one after its last, and how far the first bay is from its corner.
#[derive(Clone, Copy)]
struct Tier { r: [f64; 4], n: [usize; 2], f0: i32, f1: i32, end: f64 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let n = lot.floors as i32;
    let base = if n >= 34 { 5 } else if n >= 22 { 4 } else if n >= 12 { 3 } else if n >= 6 { 2 } else { 1 };
    k.foot(base);
    // (of a player's own steps only the last has the crown)
    let flat = lot.under;
    let shape = lot.shape.clamp(1, 3);
    let crown = if flat { 0 } else { (if n >= 34 { 3 } else if n >= 20 { 2 } else { 1 }).min(n - base - 1).max(0) };
    let up = if shape == 3 && !flat { stages(n - base) } else { [0, 0] };
    let tiers = plan(&k, lot, base, n - up[0] - up[1]);
    for (i, t) in tiers.iter().enumerate() {
        let ring = block(t.r, 0.0);
        let ss = sides(&ring);
        let last = i + 1 == tiers.len();
        let (mut z, mut f) = (k.z(t.f0), t.f0);
        if i == 0 {
            foot(&mut k, &ss, t.n, lot.ground, base);
            z = k.ledge(&ss, "Stone", k.z(base) - 0.50, 0.0, &[[0.18, 0.14], [0.18, 0.30], [0.14, 0.38]]);
            f = base;
        }
        k.area(&ring, t.f1 - t.f0);
        let top = if last && shape < 3 { t.f1 - crown } else { t.f1 };
        // the floors under the crown have limestone between their windows
        let tuck = !last && tiers[i + 1].end < END;
        let pale = if last && !flat { ((n as f64 * 0.11).round() as i32).min((top - f) / 3).max(0) } else if tuck { 2.min((top - f) / 3) } else { 0 };
        let end = k.z(top) - 0.55;
        for (j, s) in ss.iter().enumerate() {
            let y = if pale > 0 { k.z(top - pale) + 0.30 } else { end };
            strips(&mut k, s, t.n[j % 2], t.end, [z, y], f..top - pale, "Wall", "Panel");
            if pale > 0 { strips(&mut k, s, t.n[j % 2], t.end, [y, end], top - pale..top, "Wall", "Stone") }
        }
        let y = k.ledge(&ss, "Stone", end, 0.0, &[[0.15, 0.08], [0.40, 0.17]]);
        if !last { terrace(&mut k, t, &tiers[i + 1], y); continue }
        if flat { k.roof(&ring, k.z(top), 1.0, "Wall", "Stone", "Roof", true); continue }
        if shape == 3 { eight(&mut k, t, up, n) } else { spire(&mut k, t, y, n, shape == 2, lot.raised) }
    }
    k.info.eaves = k.z(n);
    k.info
}

// ------------------------------------------------------------------------------------------------------------ the plan
/// how many of `n` bays `b` wide a shaft keeps to be about `want` wide; `even`: as many cut at one end as at the other
fn keep(n: usize, b: f64, want: f64, even: bool) -> usize {
    (3.min(n)..=n).filter(|q| (!even || (n - q) % 2 == 0) && (*q == n || *q as f64 * b + 2.0 * END >= 9.0))
        .min_by(|p, q| (*p as f64 * b + 2.0 * END - want).abs().total_cmp(&(*q as f64 * b + 2.0 * END - want).abs())).unwrap_or(n)
}
/// The stages of the building up to floor `top`. A step is whole bays deep, so the windows of a wall that goes on up stay in line.
fn plan(k: &Kit, lot: Lot, base: i32, top: i32) -> Vec<Tier> {
    let (hw, hd) = (lot.w / 2.0 - IN, lot.d / 2.0 - IN);
    let bays = |h: f64| (((2.0 * h - 2.0 * END) / PITCH).round() as usize).max(2);
    let n = [bays(hw), bays(hd)];
    let b = [(2.0 * hw - 2.0 * END) / n[0] as f64, (2.0 * hd - 2.0 * END) / n[1] as f64];
    let mut t = Tier { r: [-hw, -hd, hw, hd], n, f0: 0, f1: top, end: END };
    if lot.step() || top < 12 { return vec![t] }
    // what is cut off on each side (south, east, north, west), and at which share of the height
    let mut v = vec![];
    if lot.floors < 26 {
        // a low one is one block nearly to its roof: flush with the main street, and two shallow steps high up
        let (cx, cy) = (n[0] - keep(n[0], b[0], 0.80 * lot.w, false), n[1] - keep(n[1], b[1], 0.80 * lot.d, false));
        let (mut a, mut c) = ([0, cx - cx / 2, cy - cy / 2, 0], [0, 0, cy / 2, cx / 2]);
        if c == [0; 4] && a[1] > 0 && a[2] > 0 { c[2] = a[2]; a[2] = 0 }
        for (c, share) in [(a, 0.60), (c, 0.76)] { step(&mut v, &mut t, c, b, (top as f64 * share).round() as i32, base, top) }
    } else {
        let (slim, high) = (lot.w.min(lot.d), k.z(lot.floors as i32));
        let m = (0.73 * slim).min(0.32 * high).max(0.62 * slim).max(9.4);
        let wx = if lot.shape == 2 { (0.80 * lot.w).min(1.75 * m).max(0.62 * lot.w).max(m) } else { (0.73 * lot.w).min(1.3 * m).max(0.58 * lot.w).max(m) };
        let wy = if lot.shape == 2 { m.max(0.62 * lot.d) } else { (0.73 * lot.d).min(1.3 * m).max(0.58 * lot.d).max(m) };
        let (cx, cy) = (n[0] - keep(n[0], b[0], wx, true), n[1] - keep(n[1], b[1], wy, false));
        let cut = [cy / 2, cx / 2, cy - cy / 2, cx / 2];
        for (i, share) in [0.30, 0.37, 0.46, 0.53, 0.60, 0.66].iter().enumerate() {
            // two sides at a time, that lie across from each other: the east with the back, then the south with the west
            let of = |side: usize| {
                if (i % 2 == 0) != (side == 1 || side == 2) { return 0 }
                let (c, p) = (cut[side], if cut[side] >= 5 { 3 } else { 2 });
                let j = i / 2;
                // (the larger part lower down)
                if j >= p { 0 } else { (0..c).filter(|q| q % p == j).count() }
            };
            step(&mut v, &mut t, [of(0), of(1), of(2), of(3)], b, (lot.floors as f64 * share).round() as i32, base, top);
        }
        // and the shaft itself, a little and all round, for its last quarter
        let (f, w) = ((top as f64 * 0.76).round() as i32, (t.r[2] - t.r[0]).min(t.r[3] - t.r[1]));
        if w > 12.0 && f >= t.f0.max(base) + 4 && f <= top - 5 { v.push(Tier { f1: f, ..t }); t = Tier { r: grow(t.r, -TUCK), f0: f, end: END - TUCK, ..t } }
    }
    v.push(t);
    v
}
/// Whole bays `c` less on each side from floor `f` up, if there is something to cut and the last step is far enough below.
fn step(v: &mut Vec<Tier>, t: &mut Tier, c: [usize; 4], b: V2, f: i32, base: i32, top: i32) {
    let f = f.max(t.f0.max(base) + 2);
    if c == [0; 4] || f > top - 3 { return }
    v.push(Tier { f1: f, ..*t });
    let w = c.map(|c| c as f64);
    *t = Tier { r: [t.r[0] + w[3] * b[0], t.r[1] + w[0] * b[1], t.r[2] - w[1] * b[0], t.r[3] - w[2] * b[1]], n: [t.n[0] - (c[1] + c[3]), t.n[1] - (c[0] + c[2])], f0: f, ..*t };
}

// ------------------------------------------------------------------------------------------------------------ the walls
/// The windows of a wall: pairs, and a single one in the bay at either end. True: a pair.
fn cols(l: f64, n: usize, end: f64) -> Vec<(V2, bool)> {
    let b = (l - 2.0 * end) / n as f64;
    (0..n).map(|i| {
        let c = end + b * (i as f64 + 0.5);
        let two = b > 2.95 && (n < 3 || i > 0 && i + 1 < n);
        let h = if two { (b / 2.0 - 0.50).min(1.25) } else { (b * 0.24).clamp(0.45, 0.74) };
        ([c - h, c + h], two)
    }).collect()
}
/// Some floors of a wall: flat piers the whole height, and between them the windows over panels that stand a little back.
#[allow(clippy::too_many_arguments)]
fn strips(k: &mut Kit, s: &Side, n: usize, end: f64, z: V2, f: Range<i32>, wall: &str, panel: &str) {
    if n == 0 || f.is_empty() { k.quad(s, wall, s.span(0.0), z, 0.0); return }
    let (cs, rows) = (cols(s.l, n, end), k.rows(f.start, f.end, SILL, HEAD));
    let half = 0.16;
    if !k.m.near() {
        let only: Vec<V2> = cs.iter().map(|c| c.0).collect();
        k.windows(s, &Grid { mat: wall, u: s.span(0.0), z, cols: &only, rows: &rows, win: &Win { deep: DEEP, bar: k.m.pick(0.05, 0.05, 0.0), frame: "Frame", ..WIN }, apron: if panel == "Panel" { if k.m.l == 1 { "PanelM" } else { "PanelF" } } else { panel }, ..GRID });
        if k.m.l == 1 { for (u, two) in &cs { if *two { let c = (u[0] + u[1]) / 2.0; k.quad(s, wall, [c - half, c + half], z, 0.0) } } }
        return;
    }
    let mut x = 0.0;
    for (u, _) in &cs { k.quad(s, wall, [x, u[0]], z, 0.0); x = u[1] }
    k.quad(s, wall, [x, s.l], z, 0.0);
    let behind = -DEEP - 0.03;
    for (u, two) in &cs {
        let c = (u[0] + u[1]) / 2.0;
        k.cheeks(s, wall, *u, [behind, 0.0], z);
        k.strip(s, wall, Some(*u), behind, 0.0, z[1], false);
        k.strip(s, wall, Some(*u), -BACK, 0.0, z[0], true);
        let mut y = z[0];
        for r in &rows {
            k.quad(s, panel, *u, [y, r[0]], -BACK);
            k.strip(s, "Stone", Some(*u), behind, -BACK, r[0], true);
            y = r[1];
            // (the glass goes on up behind the panel over it: nobody looks past its edge)
            let gz = [r[0] - 0.02, (r[1] + 0.30).min(z[1])];
            for g in if *two { vec![[u[0], c], [c, u[1]]] } else { vec![*u] } { k.next(); k.pane(s, "Glass", g, gz, -DEEP, 0.0) }
            let mid = (r[0] + r[1]) / 2.0 + 0.05;
            k.quad(s, "Frame", *u, [mid - 0.04, mid + 0.04], -DEEP + 0.05);
            if k.lean < 2 || r[0] < 40.0 {
                k.quad(s, "Frame", *u, [r[0], r[0] + 0.09], -DEEP + 0.04);
                k.quad(s, "Frame", *u, [r[1] - 0.08, r[1]], -DEEP + 0.04);
                for a in if *two { vec![u[0], c + half - 0.07, c - half, u[1] - 0.07] } else { vec![u[0], u[1] - 0.07] } { k.quad(s, "Frame", [a, a + 0.07], [r[0], r[1]], -DEEP + 0.04) }
            }
        }
        k.quad(s, panel, *u, [y, z[1]], -BACK);
        if *two { k.bx(s, wall, [c - half, c + half], [-DEEP, -0.05], z, "kbt") }
    }
}
/// The roof of a stage that another stands on, some of its sides or all of them set back: a deck, and along its free edges a
/// plain parapet under one line of limestone, a little higher at its corners and over its middle bay.
fn terrace(k: &mut Kit, t: &Tier, on: &Tier, z: f64) {
    let ring = block(t.r, 0.0);
    let ss = sides(&ring);
    if on.end < t.end {
        // (a step this shallow is one ledge of limestone)
        let y = z + 0.62;
        for s in &ss { k.quad(s, "Stone", s.span(0.0), [z, y], 0.0) }
        k.m.poly("Stone", &ring.iter().map(|p| at(*p, y)).collect::<Vec<_>>());
        return
    }
    k.m.poly_uv("Roof", &ring.iter().map(|p| at(*p, z)).collect::<Vec<_>>(), &ring, [0.0; 2]);
    let back = [on.r[1] - t.r[1], t.r[2] - on.r[2], t.r[3] - on.r[3], on.r[0] - t.r[0]];
    let (thick, h) = (0.34, 1.05);
    for (j, s) in ss.iter().enumerate() {
        let (a, b) = (back[(j + 3) % 4], back[(j + 1) % 4]);
        let whole = back[j] > 0.1;
        // (at a corner one of two parapets gives way)
        let trim = |free: f64| if j % 2 == 1 && free > 0.1 { thick } else { 0.0 };
        let runs = if whole { vec![[trim(a), s.l - trim(b)]] } else { vec![[thick, a], [s.l - b, s.l - thick]] };
        let bay = (s.l - 2.0 * t.end) / t.n[j % 2] as f64;
        let mid = bay * if t.n[j % 2] % 2 == 1 { 0.5 } else { 1.0 };
        for r in runs.iter().filter(|r| r[1] - r[0] > 0.2) {
            if k.m.l == 2 { k.bx(s, "Stone", *r, [-thick, 0.0], [z, z + h + 0.1], "b"); continue }
            k.bx(s, "Wall", *r, [-thick, 0.0], [z, z + h], "bt");
            k.bx(s, "Stone", *r, [-thick - 0.05, 0.07], [z + h, z + h + k.m.pick(0.18, 0.20, 0.0)], "");
            for (u, up) in [([0.0, 1.1], 0.55), ([s.l / 2.0 - mid, s.l / 2.0 + mid], 0.55), ([s.l - 1.1, s.l], 0.55)] {
                let u = [u[0].max(r[0]), u[1].min(r[1])];
                if u[1] - u[0] < 0.6 { continue }
                k.bx(s, "Stone", u, [-thick - 0.09, 0.12], [z + h - 0.25, z + h + up], "");
            }
        }
    }
}

// ------------------------------------------------------------------------------------------------------------ the copper roof
/// How a slope lies: at the heights `z` it is `i` inside the walls.
#[derive(Clone)]
struct Slope { z: Vec<f64>, i: Vec<f64> }
impl Slope {
    fn at(&self, z: f64) -> f64 {
        let k = (1..self.z.len() - 1).find(|k| z < self.z[*k]).unwrap_or(self.z.len() - 1);
        let t = ((z - self.z[k - 1]) / (self.z[k] - self.z[k - 1])).clamp(0.0, 1.0);
        self.i[k - 1] + (self.i[k] - self.i[k - 1]) * t
    }
}
/// What of the outline `p` lies where `f` is not negative (f is straight between its corners).
fn part(p: &[V2], f: impl Fn(V2) -> f64) -> Vec<V2> {
    let mut o = vec![];
    for i in 0..p.len() {
        let (a, b) = (p[i], p[(i + 1) % p.len()]);
        let (x, y) = (f(a), f(b));
        if x >= -1e-9 { o.push(a) }
        if (x > 1e-9 && y < -1e-9) || (x < -1e-9 && y > 1e-9) { o.push(lerp2(a, b, x / (x - y))) }
    }
    o
}
/// Sheets of copper with standing seams on the four slopes over the plan `r`: old ones, no two quite of one colour.
fn copper(k: &mut Kit, r: [f64; 4], sl: &Slope) {
    let top = sl.z.len() - 1;
    for (j, s) in sides(&block(r, 0.0)).iter().enumerate() {
        let n = ((s.l / 1.0).round() as usize).max(3);
        for q in 0..top {
            let (z, i) = ([sl.z[q], sl.z[q + 1]], [sl.i[q], sl.i[q + 1]]);
            let v = |p: V2| s.at(p[0], -(i[0] + (i[1] - i[0]) * p[1]), z[0] + (z[1] - z[0]) * p[1]);
            let clip = |p: Vec<V2>| part(&part(&p, |p| p[0] - i[0] - (i[1] - i[0]) * p[1]), |p| s.l - p[0] - i[0] - (i[1] - i[0]) * p[1]);
            if k.m.l == 2 { let f = clip(vec![[-1.0, 0.0], [s.l + 1.0, 0.0], [s.l + 1.0, 1.0], [-1.0, 1.0]]); if f.len() > 2 { k.m.poly("CopperF", &f.iter().map(|p| v(*p)).collect::<Vec<_>>()) } continue }
            for x in 0..n {
                let (a, b) = (s.l * x as f64 / n as f64, s.l * (x + 1) as f64 / n as f64);
                let tone = Rand::new((j * 977 + x * 31 + q * 7) as i64 + 5).random();
                let f = clip(vec![[a, 0.0], [b, 0.0], [b, 1.0], [a, 1.0]]);
                if f.len() > 2 { k.m.poly(if tone < 0.60 { "Copper" } else if tone < 0.82 { "CopperB" } else { "CopperC" }, &f.iter().map(|p| v(*p)).collect::<Vec<_>>()) }
                if x == 0 || !k.m.near() { continue }
                // the seam between two sheets, up to the hip
                let c = part(&part(&[[a, 0.0], [a, 1.0]], |p| p[0] - i[0] - (i[1] - i[0]) * p[1]), |p| s.l - p[0] - i[0] - (i[1] - i[0]) * p[1]);
                if c.len() < 2 { continue }
                let (lo, hi) = (v(c[0]), v(c[1]));
                let d = sub(hi, lo);
                let len = dot(d, d).sqrt();
                if len < 0.3 { continue }
                let (ax, up) = ([s.d[0], s.d[1], 0.0], norm(d));
                k.m.obox("Seam", lo, ax, cross(up, ax), up, 0.07, 0.13, len, "tbk");
            }
        }
        // the hip at its left end
        if k.m.mid() { for q in 0..top { k.beam(s.at(sl.i[q], -sl.i[q], sl.z[q]), s.at(sl.i[q + 1], -sl.i[q + 1], sl.z[q + 1]), 0.26, "Seam") } }
    }
}
/// What stands out of a slope: two cheeks and a small roof with its ridge, from its front `w` back into the slope; `half` its
/// width, from `z[0]` up to its eaves `z[1]` and its ridge `z[2]`. `face`: its front is closed with this.
#[allow(clippy::too_many_arguments)]
fn house(k: &mut Kit, s: &Side, c: f64, half: f64, z: V3, w: f64, sl: &Slope, cheek: &str, roof: &str, face: &str) {
    let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
    let (a, b) = (c - half, c + half);
    let (b1, b2) = (-sl.at(z[1]) - 0.15, -sl.at(z[2]) - 0.15);
    if !face.is_empty() { k.m.poly(face, &[q(a, w, z[0]), q(b, w, z[0]), q(b, w, z[1]), q(c, w, z[2]), q(a, w, z[1])]) }
    k.m.quad(cheek, q(a, b1, z[0]), q(a, w, z[0]), q(a, w, z[1]), q(a, b1, z[1]));
    k.m.quad(cheek, q(b, w, z[0]), q(b, b1, z[0]), q(b, b1, z[1]), q(b, w, z[1]));
    let (o, f) = (if face.is_empty() { 0.10 } else { k.m.pick(0.14, 0.12, 0.0) }, w + if face.is_empty() { 0.0 } else { 0.16 });
    let low = z[1] - o * (z[2] - z[1]) / half;
    k.m.quad(roof, q(b + o, f, low), q(b + o, b1, low), q(c, b2, z[2] + 0.05), q(c, f, z[2] + 0.05));
    k.m.quad(roof, q(a - o, b1, low), q(a - o, f, low), q(c, f, z[2] + 0.05), q(c, b2, z[2] + 0.05));
}
/// A square block of stone with a low pyramid on it.
fn stub(k: &mut Kit, mat: &str, r: [f64; 4], z: V2, up: f64) {
    k.m.bx(mat, r[0], r[1], z[0], r[2], r[3], z[1], "tb");
    if k.m.l == 2 { let (a, i) = (block(r, 0.0), at([(r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0], z[1] + 0.22 + up)); for j in 0..4 { k.m.poly(mat, &[at(a[j], z[1]), at(a[(j + 1) % 4], z[1]), i]) } return }
    let e = 0.10;
    let (a, half) = (grow(r, e), (r[2] - r[0]).min(r[3] - r[1]) / 2.0 + e);
    k.m.bx(mat, a[0], a[1], z[1] - 0.05, a[2], a[3], z[1] + 0.22, "");
    k.m.loft(mat, &block(a, 0.0), &block(grow(a, -half + 0.03), 0.0), z[1] + 0.22, z[1] + 0.22 + up);
}
/// The last floors in limestone, the gables, the copper roof with its dormers, and what is on its top. `y`: where the
/// limestone starts; `flat`: a hipped roof with a flat ridge.
fn spire(k: &mut Kit, t: &Tier, y: f64, n: i32, flat: bool, raised: bool) {
    let r = t.r;
    let ss = sides(&block(r, 0.0));
    let (e, slim) = (k.z(n), (r[2] - r[0]).min(r[3] - r[1]));
    // tall windows under flat arches
    let first = ((y - GH) / FL).round() as i32 + 1;
    let head = e - 0.95;
    for (j, s) in ss.iter().enumerate() {
        let c = cols(s.l, t.n[j % 2], t.end);
        let holes: Vec<Hole> = c.iter().map(|c| Hole { u: c.0, z: [y + 0.45, head], arch: (c.0[1] - c.0[0]) * 0.22 }).collect();
        let win = Win { panes: Panes::Leaves(if k.lean < 2 { 2 } else { 1 }), frame: "Frame", bar: k.m.pick(0.10, 0.10, 0.0), sill: "Stone", ..WIN };
        k.tall(s, &Tall { mat: "Stone", back: "Panel", u: s.span(0.0), z: [y, e - 0.45], w: 0.0, deep: 0.30, low: 0.0, win: &win }, &holes, &k.rows(first, n, SILL, HEAD));
        if k.m.near() { for (u, two) in &c { if *two { let m = (u[0] + u[1]) / 2.0; k.bx(s, "Stone", [m - 0.13, m + 0.13], [-0.28, -0.06], [y + 0.45, head], "kbt") } } }
    }
    // the roof: a little flatter at its foot
    let high = k.z(n);
    let steep = if flat { 2.05 } else { 2.10 };
    let most = if raised { f64::MAX } else { high * 0.24 };
    // (a low one has a small lantern)
    let lamp = cl(slim * 0.095, 0.55, 2.2).min(if raised { 2.2 } else { high * 0.026 });
    let (rise, run) = if flat { let h = (slim * 0.70).min(most); (h, (h / steep).min(slim * 0.42)) } else { let h = (slim * 0.88).min(most); (h, (slim / 2.0 - lamp * 1.1).min(h / 1.30)) };
    let z0 = e + 0.15;
    let kink = [0.17, 0.27];
    let sl = Slope { z: vec![z0, z0 + rise * kink[0], z0 + rise * 0.52, z0 + rise], i: vec![-0.02, run * kink[1], run * (kink[1] + (1.0 - kink[1]) * (0.52 - kink[0]) / (1.0 - kink[0])), run] };
    copper(k, r, &sl);
    let shoulder = cl(slim * 0.17, 1.6, 4.4).min(rise * 0.24);
    let corner = cl(slim * 0.095, 0.9, 2.2);
    for (j, s) in ss.iter().enumerate() {
        let nb = t.n[j % 2];
        let b = (s.l - 2.0 * t.end) / nb as f64;
        // the gables: one in the middle, on a long roof more; over one bay, or over two where a pier is in the middle
        let many = ((s.l / if flat { 26.0 } else { 17.0 }).round() as usize).clamp(1, 7);
        let odd = nb % 2 == 1;
        let over = if odd { if nb >= 7 { 3 } else { 1 } } else { 2 };
        let half = (b * over as f64 / 2.0 + if over == 1 { 0.62 } else { 0.45 }).min(s.l * 0.26).min(slim * 0.27).max(1.1);
        // (no more of them than stand clear of each other and of the corners)
        let many = many.min(((s.l - 2.0 * corner - 1.0) / (2.0 * half + 2.0)) as usize).max(1);
        let mids: Vec<f64> = (0..many).map(|q| { let u = s.l * (q as f64 + 0.5) / many as f64; if 2 * q + 1 == many { s.l / 2.0 } else { let v = (u - t.end) / b; t.end + b * if odd { (v - 0.5).round() + 0.5 } else { v.round() } } }).collect();
        let (zs, tip) = (z0 + shoulder, z0 + shoulder + (half * 1.25).min(rise * 0.30));
        // the cornice between them, with a copper edge
        let mut x = 0.0;
        for m in mids.iter().map(|m| [m - half, m + half]).chain([[s.l, s.l]]) {
            if m[0] - x > 0.3 {
                let p = s.part(x, m[0]);
                k.ledge(&[p], "Stone", e - 0.45, 0.0, &[[0.20, 0.12], [0.20, 0.28], [0.20, 0.42]]);
                if k.m.mid() { let q = ((p.l - 0.6) / k.m.pick(1.05, 2.1, 1.0)).round().max(1.0) as usize; let at: Vec<f64> = (0..q).map(|i| 0.3 + (p.l - 0.6) * (i as f64 + 0.5) / q as f64).collect(); k.row(&p, "Copper", &at, 0.20, z0, [0.58, 0.50, 0.16]) }
                if k.m.l < 2 { k.bx(&p, "Copper", [0.0, p.l], [0.02, 0.24], [z0, z0 + 0.24], "b") }
            }
            x = m[1];
        }
        for c in &mids { gable(k, s, *c, half, [y, e - 0.45, zs, tip], &sl, over, b) }
        // small dormers of copper: a row beside the gables, one over them
        let size = cl(slim * 0.038, 0.45, 0.85);
        let taken: Vec<V2> = mids.iter().map(|m| [m - half - 0.5, m + half + 0.5]).collect();
        for (at, row) in [(0.24, 0), (if flat { 0.62 } else { 0.56 }, 1)] {
            let zb = z0 + rise * at;
            let (zt, zr) = (zb + size * 2.0, zb + size * 3.0);
            if size < 0.5 || k.m.l == 2 || zr > z0 + rise * 0.86 || row == 1 && zb < tip - 0.3 && !flat { continue }
            let (a, d) = (sl.at(zr) + size + 0.35, s.l - sl.at(zr) - size - 0.35);
            if d <= a { continue }
            let free: Vec<V2> = if row == 0 { let mut x = a; let mut v = vec![]; for m in taken.iter().chain([&[d + size, d + size]]) { v.push([x, m[0] - size]); x = m[1] + size } v } else { vec![[a, d]] };
            for g in free { if g[1] < g[0] { continue }
                let q = ((g[1] - g[0]) / 4.2).floor() as usize + 1;
                for i in 0..q {
                    let u = if q == 1 { (g[0] + g[1]) / 2.0 } else { g[0] + (g[1] - g[0]) * (i as f64 + if row == 1 { 0.5 } else { 0.0 }) / (q as f64 - if row == 1 { 0.0 } else { 1.0 }) };
                    dormer(k, s, u, size, [zb, zt, zr], &sl);
                }
            }
        }
    }
    // piers of stone on the corners
    for (x, y0) in [(0, 1), (2, 1), (2, 3), (0, 3)] {
        let o = 0.16;
        let (px, py) = (if x == 0 { [r[0] - o, r[0] + corner] } else { [r[2] - corner, r[2] + o] }, if y0 == 1 { [r[1] - o, r[1] + corner] } else { [r[3] - corner, r[3] + o] });
        stub(k, "Stone", [px[0], py[0], px[1], py[1]], [y - 0.05, z0 + shoulder * 0.62], corner * 0.75);
    }
    let q = grow(r, -run);
    let zt = z0 + rise;
    if flat { ridge(k, q, zt, slim) } else { lantern(k, q, zt, lamp) }
}
/// A gable of limestone in the plane of the wall. `z`: where its buttresses start, its own foot, its shoulders and its tip.
#[allow(clippy::too_many_arguments)]
fn gable(k: &mut Kit, s: &Side, c: f64, half: f64, z: [f64; 4], sl: &Slope, over: usize, bay: f64) {
    let (a, b) = (c - half, c + half);
    house(k, s, c, half - 0.12, [z[1], z[2] - 0.05, z[3] - 0.15], -0.30, sl, "Stone", "Copper", "");
    k.gable(s, "Stone", "Stone", z[1], &[[a, z[2]], [c, z[3]], [b, z[2]]], [-0.45, 0.0]);
    let at: Vec<f64> = if over == 3 && half > bay * 1.3 { vec![c - bay, c, c + bay] } else if over == 1 || bay * 0.5 + 0.9 > half { vec![c] } else { vec![c - bay / 2.0, c + bay / 2.0] };
    let w = if at.len() == 1 { (half - 0.80).clamp(0.4, 1.2) } else { (bay / 2.0 - 0.62).min(0.95) };
    let (lo, top) = (z[1] + 1.05, z[2] - 0.15 + if at.len() == 1 { half * 0.35 } else { 0.0 });
    // (of three the one in the middle is the taller)
    if top - lo > 1.0 { for u in &at { let hi = if at.len() == 3 && *u == c { top + bay * 0.40 } else { top }; k.framed(s, &Hole { u: [u - w, u + w], z: [lo, hi], arch: w * 0.5 }, 0.30, 0.20, "Stone", &Win { panes: Panes::Leaves(2), frame: "Frame", ..WIN }) } }
    if k.m.near() && half > 2.0 { let y = z[2] + (z[3] - z[2]) * 0.46; k.quad(s, "Louvre", [c - 0.22, c + 0.22], [y, y + 0.95], 0.06) }
    // a buttress on either side, from the first limestone floor up, and a block on the tip
    for u in [a, b] {
        let (w, top) = (0.34, z[2] + 0.75);
        k.bx(s, "Stone", [u - w, u + w], [-0.40, 0.44], [z[0], top], "t");
        if k.m.l < 2 { k.bx(s, "Stone", [u - w - 0.07, u + w + 0.07], [-0.47, 0.51], [top, top + 0.18], "") }
        cone(k, s, "Stone", [u, 0.02], [w, 0.42], [top + if k.m.l < 2 { 0.18 } else { 0.0 }, top + 1.0]);
    }
    if k.m.mid() { k.bx(s, "Stone", [c - 0.24, c + 0.24], [-0.44, 0.04], [z[3] - 0.10, z[3] + 0.55], "b"); cone(k, s, "Stone", [c, -0.20], [0.24, 0.24], [z[3] + 0.55, z[3] + 1.05]) }
}
/// A little pyramid on a wall: its middle (along, out), half its width and depth, its foot and its tip.
fn cone(k: &mut Kit, s: &Side, mat: &str, c: V2, half: V2, z: V2) {
    let q = [[-1.0, 1.0], [1.0, 1.0], [1.0, -1.0], [-1.0, -1.0]].map(|e: V2| s.at(c[0] + e[0] * half[0], c[1] + e[1] * half[1], z[0]));
    let tip = s.at(c[0], c[1], z[1]);
    for i in 0..4 { k.m.poly(mat, &[q[i], q[(i + 1) % 4], tip]) }
}
/// A small copper dormer on a slope.
fn dormer(k: &mut Kit, s: &Side, c: f64, half: f64, z: V3, sl: &Slope) {
    let w = -sl.at(z[0]);
    house(k, s, c, half, z, w, sl, "Copper", if k.m.l == 2 { "CopperF" } else { "Seam" }, "Copper");
    if k.m.mid() { k.quad(s, "Louvre", [c - half * 0.62, c + half * 0.62], [z[0] + half * 0.35, z[1] + half * 0.12], w + 0.03) }
    if k.m.near() { for u in [-1.0, 0.0, 1.0] { let t = 0.05; k.quad(s, "Copper", [c + u * half * 0.62 - t, c + u * half * 0.62 + t], [z[0] + half * 0.35, z[1] + half * 0.12], w + 0.06) } }
}
/// The lantern on the pyramid: a square of copper posts with dark openings, a small steep roof and a short finial.
fn lantern(k: &mut Kit, top: [f64; 4], z: f64, half: f64) {
    let c = [(top[0] + top[2]) / 2.0, (top[1] + top[3]) / 2.0];
    let d = block(top, 0.0);
    k.m.poly("Copper", &d.iter().map(|p| at(*p, z)).collect::<Vec<_>>());
    // (on a long roof it stands in the middle of a ridge)
    if (top[2] - top[0]).max(top[3] - top[1]) > 2.6 * half { k.ledge(&sides(&d), "Seam", z - 0.10, 0.0, &[[0.20, 0.12], [0.22, 0.05]]); let i = grow(top, -0.02); k.m.poly("Copper", &block(i, 0.0).iter().map(|p| at(*p, z + 0.30)).collect::<Vec<_>>()) }
    let sq = |h: f64| [c[0] - h, c[1] - h, c[0] + h, c[1] + h];
    let h = half * 2.5;
    let foot = z + half * 0.55;
    let b = sq(half * 1.12);
    k.m.bx("Copper", b[0], b[1], z - 0.3, b[2], b[3], foot, "b");
    let i = sq(half * 0.80);
    k.m.bx("Louvre", i[0], i[1], foot, i[2], i[3], foot + h, "tb");
    for s in sides(&block(sq(half * 0.96), 0.0)) {
        // posts at the corners and between
        let w = half * 0.17;
        let n = if half > 1.0 { 3 } else { 2 };
        for j in 0..=n { let u = s.l * j as f64 / n as f64; if k.m.mid() || j == 0 { let u = [(u - w).max(0.0), (u + w).min(s.l)]; k.bx(&s, "Copper", u, [-half * 0.30, 0.0], [foot, foot + h], "kbt") } }
        k.bx(&s, "Copper", [0.0, s.l], [-half * 0.25, 0.02], [foot + h * 0.86, foot + h], "kb");
    }
    let y = foot + h;
    let e = sq(half * 1.18);
    k.m.bx("Seam", e[0], e[1], y, e[2], e[3], y + half * 0.18, "");
    let y = y + half * 0.18;
    k.m.loft("Copper", &block(sq(half * 1.10), 0.0), &block(sq(half * 0.42), 0.0), y, y + half * 1.3);
    k.m.loft("Copper", &block(sq(half * 0.42), 0.0), &block(sq(half * 0.13), 0.0), y + half * 1.3, y + half * 2.7);
    if k.m.mid() { let (z, r) = (y + half * 2.6, half * 0.30); k.m.loft("Seam", &ngon(c[0], c[1], r * 0.4, 6, 0.0), &ngon(c[0], c[1], r, 6, 0.0), z, z + r * 0.8); k.m.loft("Seam", &ngon(c[0], c[1], r, 6, 0.0), &ngon(c[0], c[1], r * 0.25, 6, 0.0), z + r * 0.8, z + r * 3.4) }
}
/// The flat ridge of the hipped roof: a deck behind a low edge of copper with a block on each corner.
fn ridge(k: &mut Kit, r: [f64; 4], z: f64, slim: f64) {
    let d = block(r, 0.0);
    let h = cl(slim * 0.045, 0.45, 0.9);
    let y = k.ledge(&sides(&d), "Seam", z - 0.12, 0.0, &[[0.24, 0.16], [h, 0.06]]);
    k.m.poly("Copper", &d.iter().map(|p| at(*p, y)).collect::<Vec<_>>());
    let (lx, ly) = (r[2] - r[0], r[3] - r[1]);
    // a low ventilator along the middle of a broad one
    if lx.min(ly) > 2.6 {
        let i = lx.min(ly) * 0.30;
        let v = grow(r, -i);
        k.m.bx("Copper", v[0], v[1], y, v[2], v[3], y + h * 0.9, "tb");
        k.m.bx("Seam", v[0] - 0.14, v[1] - 0.14, y + h * 0.9, v[2] + 0.14, v[3] + 0.14, y + h * 0.9 + k.m.pick(0.16, 0.2, 0.25), "b");
    }
}

// ------------------------------------------------------------------------------------------------------------ eight sides
/// A rectangle with all four corners cut, `c` along each side.
fn oct(r: [f64; 4], c: f64) -> Vec<V2> { let [x0, y0, x1, y1] = r; vec![[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]] }
/// the floors of the two stages of the crown, of `n` over the base
fn stages(n: i32) -> [i32; 2] { if n >= 28 { [4, 3] } else if n >= 17 { [3, 2] } else if n >= 9 { [2, 1] } else if n >= 4 { [1, 1] } else { [0, 0] } }
fn eight(k: &mut Kit, t: &Tier, up: [i32; 2], n: i32) {
    let slim = (t.r[2] - t.r[0]).min(t.r[3] - t.r[1]);
    let z = k.z(t.f1);
    let cut = slim * 0.27;
    // the four broad sides go on up in the plane of the shaft: only its corners stop here
    k.m.poly_uv("Roof", &block(t.r, 0.0).iter().map(|p| at(*p, z)).collect::<Vec<_>>(), &block(t.r, 0.0), [0.0; 2]);
    let mut r = grow(t.r, -0.12);
    let tall = k.z(t.f1 + up[0]) - z;
    // (over the corners' own roofs the slanting sides have their windows)
    let low = [tall * 0.34, tall * 0.60];
    if up[0] > 0 { for (x, y) in [(0, 1), (2, 1), (2, 3), (0, 3)] { corner(k, [t.r[x], t.r[y]], [if x == 0 { 1.0 } else { -1.0 }, if y == 1 { 1.0 } else { -1.0 }], cut + 0.20, [z, z + low[0], z + low[1]]) } }
    let (mut f, mut c) = (t.f1, cut);
    for (i, floors) in up.iter().enumerate() {
        if *floors == 0 { continue }
        if i == 1 { r = grow(r, -slim * 0.10); c = (r[2] - r[0]).min(r[3] - r[1]) * 0.28 }
        let ring = oct(r, c);
        let ss = sides(&ring);
        let (z0, z1, g) = (k.z(f), k.z(f + floors), f + floors);
        for (j, s) in ss.iter().enumerate() {
            let m = ((s.l - 0.9) / 3.1).round().max(1.0) as usize;
            let (cs, head) = (cols(s.l, m, 0.45), z1 - 1.0);
            // (a stage is one row of tall windows between brick piers, limestone over and under them)
            let holes: Vec<Hole> = cs.iter().map(|c| Hole { u: c.0, z: [if i == 0 && j % 2 == 1 { z0 + low[1] + 0.35 } else { z0 + 0.75 }, head], arch: (c.0[1] - c.0[0]) * 0.5 }).filter(|h| h.z[1] - h.z[0] > 1.6).collect();
            let win = Win { panes: Panes::Leaves(2), frame: "Frame", bar: k.m.pick(0.09, 0.09, 0.0), sill: "Stone", over: Over::Ring("Stone", 0.24), ..WIN };
            k.tall(s, &Tall { mat: "Wall", back: "Panel", u: s.span(0.0), z: [z0, z1 - 0.55], w: 0.0, deep: 0.30, low: 0.0, win: &win }, &holes, &k.rows(f, g, SILL, HEAD));
        }
        // stone on its eight corners
        if k.m.mid() { for s in &ss { for u in [[0.0, 0.42], [s.l - 0.42, s.l]] { let u = [if u[0] < 0.01 { s.u0(0.12) } else { u[0] }, if u[1] > s.l - 0.01 { s.u1(0.12) } else { u[1] }]; k.bx(s, "Stone", u, [0.0, 0.12], [z0, z1 - 0.55], "kbt") } } }
        let y = k.ledge(&ss, "Stone", z1 - 0.55, 0.0, &[[0.18, 0.14], [0.22, 0.30], [0.15, 0.42]]);
        k.area(&ring, *floors);
        let end = i == 1 || up[1] == 0;
        if end { cap(k, r, c, y) } else {
            k.roof(&ring, y, 0.80, "Stone", "Stone", "Roof", true);
            // low blocks where two walls meet
            for p in &ring { let l = (p[0] - (r[0] + r[2]) / 2.0).hypot(p[1] - (r[1] + r[3]) / 2.0).max(0.1); let v = [p[0] - (p[0] - (r[0] + r[2]) / 2.0) / l * 0.30, p[1] - (p[1] - (r[1] + r[3]) / 2.0) / l * 0.30]; let w = cl(slim * 0.028, 0.34, 0.6); stub(k, "Stone", [v[0] - w, v[1] - w, v[0] + w, v[1] + w], [y, y + 1.5], w) }
        }
        f = g;
    }
    if up[0] == 0 { cap(k, grow(t.r, -0.5), cut, z) }
    let _ = n;
}
/// What stands on a corner of the shaft where its eight sided crown begins: a block of limestone flush with both walls, and on it
/// half a pyramid of copper that leans on the slanting side. `p`: the corner; `d`: which way the building lies from it; `c`: how
/// much of each wall it takes.
fn corner(k: &mut Kit, p: V2, d: V2, c: f64, z: V3) {
    let tri = |c: f64, o: f64| { let q = vec![[p[0] - d[0] * o, p[1] - d[1] * o], [p[0] + d[0] * c, p[1] - d[1] * o], [p[0] + d[0] * c, p[1] + d[1] * 0.02], [p[0] + d[0] * 0.02, p[1] + d[1] * c], [p[0] - d[0] * o, p[1] + d[1] * c]]; if d[0] * d[1] < 0.0 { q.into_iter().rev().collect::<Vec<V2>>() } else { q } };
    let t = k.m.pick(0.42, 0.42, 0.0);
    k.m.prism("Stone", &tri(c, 0.0), z[0], z[1] - t, if t > 0.0 { None } else { Some("Stone") }, None);
    // (its coping)
    if t > 0.0 { k.m.prism("Stone", &tri(c, 0.20), z[1] - t, z[1], Some("Stone"), k.m.pick(Some("Stone"), None, None)) }
    let (a, b, o) = ([p[0] + d[0] * c, p[1] + d[1] * 0.25], [p[0] + d[0] * 0.25, p[1] + d[1] * c], [p[0] + d[0] * 0.25, p[1] + d[1] * 0.25]);
    let tip = at([p[0] + d[0] * c * 0.53, p[1] + d[1] * c * 0.53], z[2]);
    let mat = if k.m.l == 2 { "CopperF" } else { "Copper" };
    let (o, a, b) = (at(o, z[1]), at(a, z[1]), at(b, z[1]));
    for (i, (u, v)) in [(o, a), (b, o)].into_iter().enumerate() {
        let (u, v) = if d[0] * d[1] < 0.0 { (v, u) } else { (u, v) };
        k.m.poly(if i == 1 && k.m.l < 2 { "CopperC" } else { mat }, &[u, v, tip]);
        // standing seams
        if k.m.near() { for q in 1..4 { let e = q as f64 / 4.0; k.beam([u[0] + (v[0] - u[0]) * e, u[1] + (v[1] - u[1]) * e, u[2]], tip, 0.07, "Seam") } }
    }
    if k.m.mid() { k.beam(o, tip, 0.22, "Seam") }
}
/// The low copper cap on the last stage, and the little lantern on it.
fn cap(k: &mut Kit, r: [f64; 4], c: f64, z: f64) {
    let slim = (r[2] - r[0]).min(r[3] - r[1]);
    let rings: Vec<(Vec<V2>, f64)> = [(-0.10f64, 0.0), (0.02, 0.040), (0.12, 0.135), (0.255, 0.220), (0.385, 0.270)].iter().map(|(i, h)| { let q = grow(r, -i * slim); (oct(if *i < 0.0 { grow(r, 0.10) } else { q }, (c * (1.0 - 1.7 * i.max(0.0))).max(0.05)), z + h * slim) }).collect();
    for (j, p) in rings.windows(2).enumerate() {
        for i in 0..8 {
            let q = (i + 1) % 8;
            let mat = if k.m.l == 2 { "CopperF" } else { ["Copper", "CopperB", "Copper", "CopperC", "Copper"][(i * 2 + j * 3) % 5] };
            k.m.quad(mat, at(p[0].0[i], p[0].1), at(p[0].0[q], p[0].1), at(p[1].0[q], p[1].1), at(p[1].0[i], p[1].1));
            if k.m.mid() { k.beam(at(p[0].0[i], p[0].1), at(p[1].0[i], p[1].1), 0.22, "Seam") }
            if k.m.near() {
                let (a, b) = (p[0].0[i], p[0].0[q]);
                let m = ((b[0] - a[0]).hypot(b[1] - a[1]) / 1.0).round() as usize;
                for x in 1..m.max(1) { let v = x as f64 / m as f64; k.beam(at(lerp2(a, b, v), p[0].1), at(lerp2(p[1].0[i], p[1].0[q], v), p[1].1), 0.07, "Seam") }
            }
        }
    }
    let last = &rings[4];
    k.m.poly("Copper", &last.0.iter().map(|p| at(*p, last.1)).collect::<Vec<_>>());
    let (m, w) = ([(r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0], slim * 0.095);
    let o = |s: f64| ngon(m[0], m[1], w * s, 8, 0.5);
    let y = last.1 - 0.05;
    k.m.prism("Copper", &o(1.15), y, y + w * 0.45, Some("Copper"), None);
    k.m.prism("Louvre", &o(0.80), y + w * 0.45, y + w * 1.75, None, None);
    if k.m.mid() { for p in o(0.92) { let t = w * 0.12; k.m.bx("Copper", p[0] - t, p[1] - t, y + w * 0.45, p[0] + t, p[1] + t, y + w * 1.75, "tb") } }
    k.m.prism("Seam", &o(1.12), y + w * 1.75, y + w * 1.95, Some("Seam"), Some("Seam"));
    k.m.loft("Copper", &o(1.02), &o(0.62), y + w * 1.95, y + w * 2.5);
    k.m.loft("Copper", &o(0.62), &o(0.08), y + w * 2.5, y + w * 2.95);
}

// ------------------------------------------------------------------------------------------------------------ the street
/// Bays by twos under one opening, from both ends to the middle: the first, how many, and is it the door's.
fn groups(n: usize, door: bool) -> Vec<(usize, usize, bool)> {
    let mid = if door { if n % 2 == 1 { 1 } else { 2 } } else { 0 };
    let side = (n - mid) / 2;
    let mut v = vec![];
    if door { let mut i = 0; while i < side { let w = if side - i >= 2 { 2 } else { 1 }; v.push((i, w, false)); i += w } let r: Vec<_> = v.iter().rev().map(|g| (n - g.0 - g.1, g.1, false)).collect(); v.push((side, mid, true)); v.extend(r) }
    else { let mut i = 0; while i < n { let w = if n - i == 3 || n - i == 1 { 1 } else { 2 }; v.push((i, w, false)); i += w } }
    v
}
/// The limestone base on dark granite. 1: a lobby behind arches two floors tall; 2: shops; 3: a banking hall behind tall
/// windows between pilasters.
fn foot(k: &mut Kit, ss: &[Side], n: [usize; 2], ground: u8, base: i32) {
    let top = k.z(base) - 0.50;
    for (j, s) in ss.iter().enumerate() {
        let m = n[j % 2];
        let bay = (s.l - 2.0 * END) / m as f64;
        let u = s.span(0.0);
        let street = s.street();
        let ground = if street { ground } else { 0 };
        // how many floors the opening of the street takes
        let tall = match ground { 0 | 2 => 1, 1 => 2, _ => 3 }.min(base);
        let two = if tall == base { top } else { k.z(tall) - 0.30 };
        match ground {
            0 => {
                let c: Vec<V2> = cols(s.l, m, END).iter().map(|c| c.0).collect();
                k.windows(s, &Grid { mat: "Stone", u, z: [0.0, two], cols: &c, rows: &[[1.3, GH - 1.2]], win: &Win { deep: 0.28, frame: "Frame", bar: 0.08, sill: "Stone", ..WIN }, ..GRID });
            }
            2 => shops(k, s, m, bay, two),
            _ => hall(k, s, m, bay, two, tall, ground == 1),
        }
        if tall < base {
            let z = if ground > 0 { k.ledge(&[*s], "Stone", two, 0.0, &[[0.16, 0.12], [0.16, 0.24]]) } else { two };
            strips(k, s, m, END, [z, top], tall..base, "Stone", "StoneB");
        }
    }
}
/// The granite the walls stand on, left out at the openings `gaps`.
fn plinth(k: &mut Kit, s: &Side, gaps: &[V2], h: f64) {
    if !k.m.mid() { return }
    let mut x = f64::MIN;
    for g in gaps.iter().chain([&[f64::MAX, 0.0]]) {
        let e = [if x == f64::MIN { s.u0(0.08) } else { x }, if g[0] == f64::MAX { s.u1(0.08) } else { g[0] }];
        if e[1] - e[0] > 0.05 { k.bx(s, "Granite", e, [0.0, 0.08], [0.0, h], "kb") }
        x = g[1];
    }
}
fn shops(k: &mut Kit, s: &Side, m: usize, bay: f64, top: f64) {
    let head = GH - 0.85;
    let g = groups(m, s.main());
    let holes: Vec<Hole> = g.iter().map(|g| { let c = END + bay * (g.0 as f64 + g.1 as f64 / 2.0); let w = if g.2 { (bay * g.1 as f64 / 2.0 - 0.45).min(1.9) } else { bay * g.1 as f64 / 2.0 - 0.45 }; hole([c - w, c + w], 0.0, head) }).collect();
    k.panel(s, "Stone", s.span(0.0), [0.0, top], 0.0, &holes);
    for (i, (h, g)) in holes.iter().zip(&g).enumerate() {
        if g.2 { door(k, s, h, 0.42) } else { k.shop(s, h, 0.0, "Stone", &Shop { frame: "Bronze", foot: "Foot", awning: if g.1 > 1 { "Awning" } else { "" }, deep: 0.40, pane: 1.45, ..SHOP }, Some(if i % 2 == 0 { 0.16 } else { 0.84 })) }
    }
    plinth(k, s, &holes.iter().map(|h| h.u).collect::<Vec<_>>(), 0.75);
}
/// The door of the house: a deep hole in a frame of bronze, a marquee, and a pair of lamps.
fn door(k: &mut Kit, s: &Side, h: &Hole, lamps: f64) {
    k.entrance(s, h, 0.0, "Stone", &Entry { frame: "Bronze", cover: Cover::Metal("Bronze"), ..ENTRY });
    if !k.m.near() { k.cheeks(s, "Stone", h.u, [-0.3, 0.0], [0.0, h.z[1]]) } else { k.lamps(s, &[h.u[0] - lamps, h.u[1] + lamps], 0.0, 2.3) }
}
/// Tall windows of bronze: under round arches (`round`), or between pilasters under a plain entablature.
fn hall(k: &mut Kit, s: &Side, m: usize, bay: f64, top: f64, tall: i32, round: bool) {
    let mid = if s.main() { m / 2 } else { usize::MAX };
    let half = (bay / 2.0 - if round { 0.52 } else { 0.68 }).min(1.35);
    let head = top - if round { 0.62 } else { 1.15 };
    let foot = if round { 0.75 } else { 1.25 };
    let holes: Vec<Hole> = (0..m).map(|i| { let c = END + bay * (i as f64 + 0.5); Hole { u: [c - half, c + half], z: [if i == mid { 0.0 } else { foot }, head], arch: if round && tall > 1 { half } else { 0.0 } } }).collect();
    // (no deeper than this, or a front seen along the street is all piers)
    let deep = if round { 0.42 } else { 0.32 };
    let mut rows = vec![[foot, if tall > 1 { GH - 0.75 } else { head }]];
    for f in 1..tall { rows.push([k.z(f) + 0.35, if f + 1 == tall { head } else { k.z(f + 1) - 0.55 }]) }
    let win = Win { panes: Panes::Leaves(3), frame: "Bronze", bar: 0.09, sill: "Stone", over: if round { Over::Ring("StoneB", 0.30) } else { Over::None }, glass: "Lobby", ..WIN };
    k.tall(s, &Tall { mat: "Stone", back: "Bronze", u: s.span(0.0), z: [0.0, top], w: 0.0, deep, low: 0.0, win: &win }, &holes, &rows);
    if let Some(h) = holes.get(mid) {
        let z = 3.9f64.min(head - 0.3);
        k.doorway(s, h.mid(), (half - 0.02).min(1.5), -deep, z, 0.34, "Bronze");
        if k.m.near() { k.lamps(s, &[h.u[0] - 0.36, h.u[1] + 0.36], 0.16, 2.5) }
    }
    if let (true, Some(h)) = (round, holes.get(mid)) {
        // the door's bay stands out in a frame of its own, with a small cornice on it
        let (a, b, y) = (h.u[0] - 0.10, h.u[1] + 0.10, top - 0.02);
        for u in [[a - 0.52, a], [b, b + 0.52]] { k.pier(s, "Stone", u, [0.0, 0.16], [0.0, y], false); if k.m.near() { k.bx(s, "Stone", [u[0] - 0.06, u[1] + 0.06], [0.0, 0.24], [y - half - 0.5, y - half - 0.2], "k"); k.bx(s, "Granite", [u[0] - 0.05, u[1] + 0.05], [0.0, 0.22], [0.0, 0.9], "kb") } }
        k.bx(s, "Stone", [a - 0.70, b + 0.70], [0.0, 0.42], [y, y + 0.34], "k");
        k.bx(s, "Stone", [a - 0.52, b + 0.52], [0.0, 0.26], [y + 0.34, y + 0.95], "kb");
    }
    if !round {
        // pilasters: a foot, a flat shaft, a head; from afar the shaft alone
        for i in 0..=m {
            let c = END + bay * i as f64;
            let w = 0.44;
            let c = if i == 0 { w + 0.12 } else if i == m { s.l - w - 0.12 } else { c };
            k.pier(s, "Stone", [c - w, c + w], [0.0, 0.16], [foot, head + 0.10], false);
            if k.m.near() { k.bx(s, "Stone", [c - w - 0.09, c + w + 0.09], [0.0, 0.23], [foot, foot + 0.35], "kb"); k.bx(s, "Stone", [c - w - 0.09, c + w + 0.09], [0.0, 0.25], [head - 0.42, head + 0.10], "k") }
        }
        k.ledge(&[*s], "Stone", head + 0.10, 0.0, &[[0.70, 0.30], [0.14, 0.42]]);
    }
    let gaps: Vec<V2> = holes.get(mid).map(|h| h.u).into_iter().collect();
    plinth(k, s, &gaps, if round { 0.72 } else { 1.15 });
}
