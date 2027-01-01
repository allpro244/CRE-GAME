//! ORANGE BRICK ZIGGURAT, after the Barclay-Vesey Building, 140 West Street (1926), and the Western Union Building, 60 Hudson
//! Street (1930), New York: a broad mountain of brick on a grid of whole bays. Strong piers run from the street to the sky, in
//! brick that goes by even steps from deep red at the pavement to a light orange on top; a long straight wall, and over it one
//! step, two or three (by its height) to one broad tower, whose piers break the skyline like carved crags. Shapes: corners
//! that step first; broad terraces; one great tower on shoulders. Every step falls on a pier.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.6;
const FL: f64 = 3.8;
/// how far the piers stand out
const OUT: f64 = 0.52;
/// the brick from the street to the top
const W: [&str; 10] = ["W0", "W1", "W2", "W3", "W4", "W5", "W6", "W7", "W8", "W9"];
/// the same as one sees it from afar, with the shade between the piers in it
const F: [&str; 10] = ["F0", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9"];
/// and what lies in the shade between the piers there: the panels under the windows
const S: [&str; 10] = ["S0", "S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S8"];
/// how far out the one wall of the far level stands
const MID: f64 = OUT * 0.6;
fn skin(k: &Kit) -> &'static [&'static str; 10] { if k.m.l == 2 { &F } else { &W } }

/// The brick's colour at a height: how far it is between the first and the last at two heights.
#[derive(Clone, Copy)]
struct Fade { z: V2, t: V2 }
impl Fade {
    fn at(&self, z: f64) -> usize {
        let t = self.t[0] + (self.t[1] - self.t[0]) * ((z - self.z[0]) / (self.z[1] - self.z[0])).clamp(0.0, 1.0);
        (t * 8.99) as usize
    }
}
/// The bays of the lot: how many each way, how wide, and a pier.
#[derive(Clone, Copy)]
struct Bays { n: [i32; 2], p: V2, pier: f64 }
impl Bays {
    /// The middles of the piers along a wall. Its bays are the lot's own; where it meets another wall in a corner that looks in,
    /// there is no pier and the last window goes nearly up to it.
    fn marks(&self, s: &Side) -> Vec<f64> {
        let p = if s.o[1].abs() > 0.5 { self.p[0] } else { self.p[1] };
        let (inn, e) = (inner(s), self.pier * 0.75);
        let (a, z) = (if inn[0] { -0.1 * self.pier } else { e }, if inn[1] { s.l + 0.1 * self.pier } else { s.l - e });
        let n = ((z - a) / p).round().max(1.0);
        let b = if inn[0] == inn[1] { (z - a) / n } else { p };
        (0..=n as usize).map(|i| if i == 0 { a } else if i as f64 == n { z } else if inn[0] { z - b * (n - i as f64) } else { a + b * i as f64 }).collect()
    }
    fn piers(&self, s: &Side) -> Vec<V2> {
        let (c, h, inn) = (self.marks(s), self.pier / 2.0, inner(s));
        let n = c.len() - 1;
        (0..=n).map(|i| [if i > 0 { c[i] - h } else if inn[0] { 0.0 } else { s.u0(OUT) }, if i < n { c[i] + h } else if inn[1] { s.l } else { s.u1(OUT) }]).collect()
    }
    /// the piers that stand out of the wall
    fn real(&self, s: &Side) -> Vec<V2> { let (mut p, inn) = (self.piers(s), inner(s)); if inn[1] { p.pop(); } if inn[0] { p.remove(0); } p }
    fn openings(&self, s: &Side) -> Vec<V2> { let h = self.pier / 2.0; self.marks(s).windows(2).map(|c| [c[0] + h, c[1] - h]).collect() }
}
/// which ends of a wall lie in a corner that looks in
fn inner(s: &Side) -> [bool; 2] { [s.e[0] < -0.5, s.e[1] < -0.5] }
/// So many whole bays inside the lot's walls, with so many bays cut out of every corner, over these floors.
#[derive(Clone)]
struct Tier { f: Range<i32>, inset: i32, notch: i32 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.25 - OUT, lot.d / 2.0 - 0.25 - OUT, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    // (its windows are many: the bars of their frames are left out)
    k.lean = 2;
    let pitch = cl(slim / 7.0, 2.9, 4.15);
    let pier = pitch * 0.265;
    let count = |l: f64| ((2.0 * l - 1.5 * pier) / pitch).round().max(1.0);
    let c = [count(hw), count(hd)];
    let b = Bays { n: [c[0] as i32, c[1] as i32], p: [(2.0 * hw - 1.5 * pier) / c[0], (2.0 * hd - 1.5 * pier) / c[1]], pier };
    let tiers = mass(&lot, n, &b, slim);
    let base = if tiers[0].f.end >= 5 { 2 } else { 1 };
    k.foot(base);
    let t = match (lot.raised, lot.under) { (false, false) => [0.0, 1.0], (false, true) => [0.0, 0.62], (true, true) => [0.62, 0.80], _ => [0.70, 1.0] };
    let fade = Fade { z: [0.0, k.z(n)], t };
    let ring = |t: &Tier| {
        let (x, y) = (b.p[0] * t.inset as f64, b.p[1] * t.inset as f64);
        let q = [-hw + x, -hd + y, hw - x, hd - y];
        if t.notch > 0 { cross_plan(q, [b.p[0] * t.notch as f64, b.p[1] * t.notch as f64]) } else { block(q, 0.0) }
    };
    for (i, t) in tiers.iter().enumerate() {
        let r = ring(t);
        let ss = sides(&r);
        let mut z = k.z(t.f.start);
        let mut f = t.f.clone();
        if i == 0 { z = foot(&mut k, &ss, &b, lot.ground, base, &fade); f.start = base }
        for s in &ss { wall(&mut k, s, &b, z, f.clone(), &fade) }
        let last = i + 1 == tiers.len();
        let whole = !lot.under && b.n[0].min(b.n[1]) >= 3 && n >= 5;
        // (where the next tier cuts the corners alone, the middle of the wall goes on up)
        let corners = tiers.get(i + 1).filter(|u| u.inset == t.inset).map_or(0, |u| u.notch as usize);
        let y = k.z(t.f.end);
        k.m.poly_uv("Roof", &r.iter().map(|p| at(*p, y)).collect::<Vec<_>>(), &r, [0.0; 2]);
        let big = cl(slim / 32.0, 0.62, 1.30);
        for s in &ss { crags(&mut k, s, &b, y, corners, last, if last { big * 0.75 } else { big * 0.42 }, &fade) }
        k.area(&r, t.f.end - t.f.start);
        if last {
            let (x, y0) = (b.p[0] * t.inset as f64, b.p[1] * t.inset as f64);
            let q = [-hw + x, -hd + y0, hw - x, hd - y0];
            if whole { head(&mut k, q, &b, t.notch as f64, y, big, &fade); k.info.eaves = y } else {
                let r = grow(q, -0.62);
                if r[2] - r[0] > 2.0 && r[3] - r[1] > 2.0 { k.info.trays.push(crate::Tray { x0: r[0], y0: r[1], x1: r[2], y1: r[3], z: y + 0.02 }) } else { k.info.eaves = y }
            }
        }
    }
    k.info
}
/// The mass: a straight wall for six or seven tenths of the height, then one step under 20 floors, two under 40 and three over
/// that, each shorter than the one under it, to a tower of half the width and more.
fn mass(lot: &Lot, n: i32, b: &Bays, slim: f64) -> Vec<Tier> {
    let m = b.n[0].min(b.n[1]);
    let plain = vec![Tier { f: 0..n, inset: 0, notch: 0 }];
    if lot.under || m < 4 || n < 5 { return plain }
    // how many bays in the tower stands, and how many a corner loses
    let most = ((m as f64 * 0.26) as i32).max(1);
    let bite = if m >= 9 { 2 } else { 1 };
    let steps = if n < 20 || (n as f64) * FL < 1.9 * slim { 1 } else if n < 40 { 2 } else { 3 };
    let crown = ((0.46 * slim / FL).round() as i32).clamp(2, (n / 7).max(2));
    if lot.shape == 3 && n >= 20 && m >= 6 && n as f64 * FL > 6.0 * slim {
        // very slender: one sheer wall, and the corners cut at its top
        return vec![Tier { f: 0..n - crown, inset: 0, notch: 0 }, Tier { f: n - crown..n, inset: 0, notch: bite }];
    }
    if lot.shape == 3 && n >= 20 && m >= 6 {
        // shoulders low down, whose corners step first, then one sheer tower, a tall one with cut corners at its top
        let f = (n as f64 * 0.25).round() as i32;
        let g = f + ((0.34 * slim / FL).round() as i32).clamp(2, n / 8);
        let i = if m >= 11 { 2 } else { 1 };
        let mut v = vec![Tier { f: 0..f, inset: 0, notch: 0 }, Tier { f: f..g, inset: 0, notch: i }, Tier { f: g..n, inset: i, notch: 0 }];
        if n >= 40 {
            v[2].f.end = n - crown;
            v.push(Tier { f: n - crown..n, inset: i, notch: if m - 2 * i >= 8 { 2 } else { 1 } });
        }
        return v;
    }
    // the steps on the way up: how many bays in, and the corners
    let way: Vec<(i32, i32)> = match (lot.shape, steps) {
        (2, 1) => vec![(most.min(2), 0)],
        (2, _) if most >= 3 => if steps == 2 { vec![(2, 0), (most, 0)] } else { vec![(1, 0), (2, 0), (3, 0)] },
        (2, 2) => (1..=most).map(|i| (i, 0)).collect(),
        (2, _) => (1..=most).map(|i| (i, 0)).chain((m - 2 * most >= 4).then_some((most, 1))).collect(),
        (3, 1) if m >= 6 => vec![(1, 1)],
        (3, _) => vec![(0, 1)],
        (_, 1) => vec![(0, bite)],
        (_, 2) => vec![(0, bite), (bite, 0)],
        _ => [(0, bite), (bite, 0)].into_iter().chain((m - 2 * bite >= 4).then_some((bite, 1))).collect(),
    };
    let share: &[f64] = match way.len() { 1 => &[1.0], 2 => &[0.57, 0.43], _ => &[0.43, 0.33, 0.24] };
    let all = (n as f64 * if steps == 1 { 0.25 } else { 0.35 }).min(slim * [0.75, 1.15, 1.5][way.len() - 1] / FL).max(2.0 * way.len() as f64);
    let each: Vec<i32> = share.iter().map(|s| ((all * s).round() as i32).max(1)).collect();
    let mut f = n - each.iter().sum::<i32>();
    let mut v = vec![Tier { f: 0..f, inset: 0, notch: 0 }];
    for (e, (inset, notch)) in each.into_iter().zip(way) { v.push(Tier { f: f..f + e, inset, notch }); f += e }
    v
}
/// A rectangle with a piece `c` cut out of each corner.
fn cross_plan(r: [f64; 4], c: V2) -> Vec<V2> {
    let ([x0, y0, x1, y1], [a, b]) = (r, c);
    vec![[x0 + a, y0], [x1 - a, y0], [x1 - a, y0 + b], [x1, y0 + b], [x1, y1 - b], [x1 - a, y1 - b], [x1 - a, y1], [x0 + a, y1], [x0 + a, y1 - b], [x0, y1 - b], [x0, y0 + b], [x0 + a, y0 + b]]
}
/// Runs of floors in one brick: which, and from what floor to what.
fn runs(k: &Kit, f: Range<i32>, fade: &Fade) -> Vec<(usize, i32, i32)> {
    let mut v: Vec<(usize, i32, i32)> = vec![];
    for i in f { let c = fade.at(k.z(i)); match v.last_mut() { Some(l) if l.0 == c => l.2 = i + 1, _ => v.push((c, i, i + 1)) } }
    v
}
/// The wall of a tier: brick panels and wide windows, a rib of brick up the middle of each, and the piers in brick a shade lighter.
fn wall(k: &mut Kit, s: &Side, b: &Bays, z0: f64, f: Range<i32>, fade: &Fade) {
    if k.m.l == 2 {
        let run: Vec<(usize, V2)> = runs(k, f.clone(), fade).into_iter().map(|(c, f0, f1)| (c, [if f0 == f.start { z0 } else { k.z(f0) }, k.z(f1)])).collect();
        return afar(k, s, b, &run, &k.rows(f.start, f.end, 0.95, 3.12));
    }
    let cols = b.openings(s);
    let win = Win { panes: Panes::Sash(1, 1), frame: "Frame", deep: 0.34, bar: 0.085, ..WIN };
    for (c, f0, f1) in runs(k, f.clone(), fade) {
        let z = [if f0 == f.start { z0 } else { k.z(f0) }, k.z(f1)];
        k.windows(s, &Grid { mat: skin(k)[c], u: s.span(0.0), z, cols: &cols, rows: &k.rows(f0, f1, 0.95, 3.12), win: &win, ..GRID });
        piers(k, s, b, skin(k)[c + 1], z);
        if !k.m.near() { for o in &cols { let m = (o[0] + o[1]) / 2.0; k.quad(s, skin(k)[c], [m - 0.17, m + 0.17], z, 0.10) } }
        if k.m.near() {
            for o in &cols { ribs(k, s, *o, skin(k)[c + 1], z) }
            // a course of brick on end under every window
            if s.street() { for f in f0..f1 { let y = k.z(f) + 0.95; for o in &cols { k.quad(s, skin(k)[c + 1], *o, [y - 0.30, y - 0.04], 0.015) } } }
        }
    }
}
/// The same from afar: one wall half way out in the light brick of the piers and as much of the jambs as hides the glass close up, brick by brick (`run`: which, from where to where),
/// and between them, in the shade, the windows (`rows`) and the panels over and under each, so that the piers still run up it.
fn afar(k: &mut Kit, s: &Side, b: &Bays, run: &[(usize, V2)], rows: &[V2]) {
    let (o, e) = (s.out(MID), s.u0(MID));
    let cols: Vec<V2> = b.openings(s).iter().map(|c| [c[0] + 0.33 - e, c[1] - 0.33 - e]).collect();
    let all = [cols[0][0], cols[cols.len() - 1][1]];
    let z = [run[0].1[0], run[run.len() - 1].1[1]];
    for (c, z) in run {
        let mut x = o.u0(0.0);
        for q in &cols { k.quad(&o, F[c + 1], [x, q[0]], *z, 0.0); x = q[1] }
        k.quad(&o, F[c + 1], [x, o.u1(0.0)], *z, 0.0);
        k.cheeks(&o, F[c + 1], all, [-0.12, 0.0], *z);
    }
    k.glazing(&o, "Glass", [all[0] - 0.05, all[1] + 0.05], z, -0.12, if cols.len() > 1 { cols[1][0] - cols[0][0] } else { 4.0 });
    // (the ledge under a window hides the foot of its glass from above: the panel under it is so much higher)
    let mut y = z[0];
    for r in rows.iter().map(|r| [r[0] + 0.38, r[1]]).chain([[z[1]; 2]]) {
        let c = run.iter().find(|q| (y + r[0]) / 2.0 < q.1[1]).map_or(run[run.len() - 1].0, |q| q.0);
        k.quad(&o, S[c], all, [y, r[0]], -0.03);
        y = r[1];
    }
}
fn ribs(k: &mut Kit, s: &Side, o: V2, mat: &str, z: V2) {
    let (w, c) = (o[1] - o[0], (o[0] + o[1]) / 2.0);
    if w < 1.5 { return }
    k.bx(s, mat, [c - 0.17, c + 0.17], [-0.32, 0.16], z, "kbt");
}
fn piers(k: &mut Kit, s: &Side, b: &Bays, mat: &str, z: V2) {
    if k.m.l == 2 { for p in b.real(s) { k.quad(s, mat, [p[0].max(s.u0(MID)), p[1].min(s.u1(MID))], z, MID) } return }
    for p in &b.real(s) {
        k.pier(s, mat, *p, [0.0, OUT], z, false);
        // a slim rib up the middle of each
        if k.m.near() && s.street() { let c = (p[0].max(0.0) + p[1].min(s.l)) / 2.0; k.bx(s, mat, [c - b.pier * 0.22, c + b.pier * 0.22], [OUT, OUT + 0.15], z, "kbt") }
    }
}
/// The last and smallest block, on the tower's roof: tall blind openings between the piers, its engines out of sight behind them,
/// under the highest crags.
fn head(k: &mut Kit, q: [f64; 4], b: &Bays, notch: f64, z: f64, big: f64, fade: &Fade) {
    let slim = (q[2] - q[0]).min(q[3] - q[1]);
    let by = if notch > 0.0 { [b.p[0] * notch, b.p[1] * notch] } else { [b.p[0].min(slim * 0.17), b.p[1].min(slim * 0.17)] };
    let r = [q[0] + by[0], q[1] + by[1], q[2] - by[0], q[3] - by[1]];
    if (r[2] - r[0]).min(r[3] - r[1]) < 2.4 { return }
    let ring = block(r, 0.0);
    let top = z + cl(slim * if z > 2.2 * slim { 0.23 } else { 0.16 }, 2.6, 6.4);
    let c = fade.at(z);
    for s in &sides(&ring) {
        k.quad(s, skin(k)[c], s.span(0.0), [z, top], 0.0);
        for o in b.openings(s) {
            // blind panels in the dark brick of the street, with a slot in each half for the engines' air
            let dark = if k.m.l == 2 { S[c.saturating_sub(4)] } else { W[c.saturating_sub(4)] };
            k.quad(s, dark, [o[0] + 0.25, o[1] - 0.25], [z + 0.9, top - 0.4], 0.02);
            if !k.m.mid() { continue }
            let w = (o[1] - o[0]) * 0.085;
            for x in [(o[0] * 3.0 + o[1]) / 4.0, (o[0] + o[1] * 3.0) / 4.0] { k.quad(s, "Frame", [x - w, x + w], [z + 1.3, top - 0.8], 0.04) }
            if k.m.near() { ribs(k, s, o, skin(k)[c + 1], [z, top]) }
        }
        if k.m.mid() { piers(k, s, b, skin(k)[c + 1], [z, top]) }
    }
    k.m.poly("Roof", &ring.iter().map(|p| at(*p, top + 0.9)).collect::<Vec<_>>());
    for s in &sides(&ring) { crags(k, s, b, top, 0, true, big, fade) }
    // the engines' brick house in the middle of it, a little higher than the crags: the mountain ends in a solid top
    let small = (r[2] - r[0]).min(r[3] - r[1]);
    let e = grow(r, -cl(small * 0.23, 0.9, 3.8));
    if small < 5.0 { return }
    let ring = block(e, 0.0);
    let y = top + 0.95 + 0.70 * big * 3.0 + small * 0.05;
    for s in &sides(&ring) {
        k.quad(s, skin(k)[c], s.span(0.0), [top + 0.9, y], 0.0);
        k.bx(s, "Cap", s.span(0.10), [-0.40, 0.10], [y, y + 0.30], "lr");
        if k.m.mid() { k.bx(s, skin(k)[c], s.span(-0.40), [-0.42, -0.02], [y - 0.62, y + 0.02], "lrbtf") }
        if k.m.mid() { let n = (s.l / 1.9).round().max(1.0); for i in 0..=n as usize { let u = s.l * i as f64 / n; let v = [if i == 0 { s.u0(0.22) } else { u - 0.26 }, if i as f64 == n { s.u1(0.22) } else { u + 0.26 }]; k.pier(s, skin(k)[c + 1], v, [0.0, 0.22], [top + 0.9, y + 0.02], false) } }
    }
    k.m.poly("Roof", &ring.iter().map(|p| at(*p, y - k.m.pick(0.60, 0.60, 0.0))).collect::<Vec<_>>());
    let e = grow(e, -0.45);
    if (e[2] - e[0]).min(e[3] - e[1]) > 5.0 { k.info.trays.push(crate::Tray { x0: e[0], y0: e[1], x1: e[2], y1: e[3], z: y - 0.58 }) }
}
/// The top of a tier: a parapet that climbs bay by bay to the middle of the wall, and the ends of the piers over it, every other
/// one higher. `corners`: only so many bays at each end (0: all), since the wall between goes on up. `big`: about how much a bay climbs.
#[allow(clippy::too_many_arguments)]
fn crags(k: &mut Kit, s: &Side, b: &Bays, z: f64, corners: usize, last: bool, big: f64, fade: &Fade) {
    let (cols, piers) = (b.openings(s), b.piers(s));
    let n = cols.len();
    let c = fade.at(z);
    let (mat, lit) = (skin(k)[c], skin(k)[c + 1]);
    let high = |j: usize| { let d = j.min(n - 1 - j).min(3) as f64; (if last { 0.95 } else { 1.0 }) + 0.70 * big * d };
    let shown = |j: usize| corners == 0 || j < corners || j + corners >= n;
    let inn = inner(s);
    let back = -0.42;
    if k.m.l == 2 {
        // (from afar: the wall's edge in one piece, its higher middle, and the points of the highest crags)
        let (w, l) = (MID, s.l);
        if corners > 0 { for u in [[s.u0(w), cols[corners - 1][1]], [cols[n - corners][0], s.u1(w)]] { k.bx(s, lit, u, [back, w], [z, z + high(0) + 0.35], "blr") } return }
        k.bx(s, lit, s.span(w), [back, w], [z, z + high(0) + 0.35], "blr");
        if n > 2 { let i = 1 + (n - 1) / 5; k.bx(s, lit, [piers[i][0], piers[n - i][1]], [back, w], [z + high(0), z + high(n / 2) + 0.20], "b") }
        if last && l > 6.0 { for i in (1..n).step_by(2) { let c = (piers[i][0] + piers[i][1]) / 2.0; k.bx(s, lit, [c - 0.5, c + 0.5], [back, w], [z + high(0), z + high(i.min(n - i)) + 1.7 * big], "b") } }
        return;
    }
    for (j, _) in cols.iter().enumerate().filter(|(j, _)| shown(*j)) {
        let u = [if j == 0 { s.u0(0.0).max(0.0) } else { piers[j][0].max(0.0) }, if j + 1 == n { s.l } else { piers[j + 1][1].min(s.l) }];
        let h = high(j);
        k.bx(s, mat, u, [back, 0.0], [z, z + h], "blr");
        k.bx(s, "Cap", u, [back - 0.05, 0.10], [z + h, z + h + 0.20], if k.m.near() { "blr" } else { "kblr" });
        // upright bricks in the panel
        if k.m.near() && h > 1.2 { let o = cols[j]; for t in [0.25, 0.5, 0.75] { let c = o[0] + (o[1] - o[0]) * t; k.bx(s, lit, [c - 0.15, c + 0.15], [0.0, 0.16], [z + 0.1, z + h], "kbt") } }
    }
    for (i, p) in piers.iter().enumerate() {
        let (l, r) = (i > 0 && shown(i - 1), i < n && shown(i));
        // (beside the wall that goes on up its own pier stands there)
        if !(l && r) && i > 0 && i < n || i == 0 && inn[0] || i == n && inn[1] { continue }
        let h = (if l { high(i - 1) } else { 0.0 }).max(if r { high(i) } else { 0.0 });
        let odd = i.min(n - i) % 2 == 1;
        let up = h + if last { (if odd { 1.45 } else { 0.75 }) * big } else if odd { 1.05 } else { 0.65 };
        let (a, e) = (p[0].max(if i == 0 && !s.main() && s.e[0] > 0.0 { back } else { p[0] }), p[1]);
        k.bx(s, lit, [a, e], [back - 0.06, OUT], [z, z + up], "b");
        let (c, w) = ((p[0] + p[1]) / 2.0, (p[1] - p[0]) / 2.0);
        // two narrower stones on it: a carved point
        let t = if last { 0.50 * big + 0.12 } else { 0.40 };
        if !k.m.near() { k.bx(s, "Cap", [c - w * 0.62, c + w * 0.62], [back + 0.14, OUT - 0.16], [z + up, z + up + t], "b"); continue }
        k.bx(s, "Cap", [c - w * 0.78, c + w * 0.78], [back + 0.10, OUT - 0.14], [z + up, z + up + t * 0.62], "b");
        k.bx(s, "Cap", [c - w * 0.48, c + w * 0.48], [back + 0.24, OUT - 0.28], [z + up + t * 0.62, z + up + t * 1.25], "b");
    }
}
/// The street floors: one tall opening to a bay between the piers. 1: a lobby under heads of stepped brick; 2: shops under
/// round arches; 3: an open walk behind the arches of the main street, and shops beside it. Returns where the walls over it start.
fn foot(k: &mut Kit, ss: &[Side], b: &Bays, ground: u8, base: i32, fade: &Fade) -> f64 {
    let top = k.z(base);
    let c = fade.at(0.0);
    let (mat, lit) = (skin(k)[c], skin(k)[c + 1]);
    let head = top - if base > 1 { 1.0 } else { 0.7 };
    for s in ss {
        let cols = b.openings(s);
        let wide = cols[0][1] - cols[0][0];
        let mid = if s.main() { cols.len() / 2 } else { usize::MAX };
        let u = s.span(0.0);
        let street = s.street();
        let low = GH - 0.75;
        let walk = ground == 3 && s.main();
        let shops = ground == 2 || ground == 3 && !walk;
        if k.m.l == 2 && !street { afar(k, s, b, &[(c, [0.0, top])], &[vec![[1.2, 4.2]], k.rows(1, base, 0.95, 3.12)].concat()); continue }
        if k.m.l == 2 {
            // (from afar: the piers down to the pavement, and one tall opening between each two)
            let all = [cols[0][0], cols[cols.len() - 1][1]];
            if walk { k.quad(s, "Bronze", [all[0] - 0.1, all[1] + 0.1], [0.0, head + 0.1], -0.10) } else {
                k.glazing(s, if shops { "Shop" } else { "Lobby" }, [all[0] - 0.1, all[1] + 0.1], [0.0, head + 0.1], -0.10, wide + b.pier)
            }
            k.cheeks(s, mat, all, [-0.12, MID], [0.0, head]);
            if base > 1 { k.quad(s, "Bronze", all, [low - 0.5, GH + 0.45], -0.04) }
            k.quad(s, lit, all, [head, top + 0.4], MID - 0.06);
            if ground != 1 { for o in &cols {
                let (r, y) = ((o[1] - o[0]) / 2.0, head - (o[1] - o[0]) / 2.0);
                for (u, d) in [(o[0], 1.0), (o[1], -1.0)] {
                    let q = [s.at(u, MID - 0.04, head + 0.02), s.at(u, MID - 0.04, y), s.at(u + d * r * 0.29, MID - 0.04, y + r * 0.71), s.at(u + d * r, MID - 0.04, head + 0.02)];
                    if d > 0.0 { k.m.poly(lit, &q) } else { k.m.poly(lit, &[q[3], q[2], q[1], q[0]]) }
                }
            } }
        } else if street {
            let deep = if walk { 2.6 } else { 0.62 };
            let arch = if ground == 1 { 0.0 } else { wide / 2.0 };
            let holes: Vec<Hole> = cols.iter().map(|c| Hole { u: *c, z: [0.0, head], arch }).collect();
            let win = Win { panes: Panes::Leaves(3), frame: "Bronze", bar: 0.10, over: if ground == 1 { Over::None } else { Over::Ring("Cap", 0.30) }, ..WIN };
            let rows = if base > 1 { vec![[0.45, low], [GH + 0.25, head]] } else { vec![[0.45, head]] };
            let from = if shops && base > 1 { low } else { 0.0 };
            k.tall(s, &Tall { mat, back: "Bronze", u, z: [0.0, top], w: 0.0, deep, low: if shops && base < 2 { 0.0 } else { from }, win: &win }, &holes, &rows);
            if walk && k.m.mid() { for h in &holes { k.strip(s, "Paving", Some(h.u), -deep, 0.0, 0.02, true) } }
            
            for (i, h) in holes.iter().enumerate() {
                if i == mid {
                    if shops && base > 1 { k.cheeks(s, mat, h.u, [-deep, 0.0], [0.0, low]); k.quad(s, "Bronze", h.u, [0.0, low], -deep) }
                    k.doorway(s, h.mid(), 1.45f64.min(wide / 2.0 - 0.05), -deep, 3.9, 0.30, "Bronze");
                    if k.m.near() { let e = b.pier * 0.5; k.lamps(s, &[h.u[0] - e, h.u[1] + e], OUT + 0.16, 2.6) }
                } else if shops && base > 1 { k.shop(s, &hole(h.u, 0.0, low), 0.0, mat, &Shop { frame: "Bronze", foot: "Granite", awning: if ground == 2 { "Awning" } else { "" }, deep, pane: 1.5, ..SHOP }, Some(if i % 2 == 0 { 0.22 } else { 0.78 })) }
                // the head of stepped brick
                if ground == 1 && k.m.mid() {
                    let (w, d) = (wide * 0.15, 0.62);
                    for (j, y) in [(1.0, 1.35), (2.0, 0.68)] {
                        for x in [[h.u[0] + w * (j - 1.0), h.u[0] + w * j], [h.u[1] - w * j, h.u[1] - w * (j - 1.0)]] { k.bx(s, mat, x, [-d + 0.02, -0.01], [head - y, head], "kt") }
                    }
                    if k.m.near() { for j in 0..3 { let o = 0.12 * j as f64; k.quad(s, if j % 2 == 0 { lit } else { mat }, [h.u[0] + o, h.u[1] - o], [head + 0.05 + 0.2 * j as f64, head + 0.22 + 0.2 * j as f64], 0.02 + 0.01 * j as f64) } }
                }
            }
        } else {
            let rows = [vec![[1.2, 4.2]], k.rows(1, base, 0.95, 3.12)].concat();
            k.windows(s, &Grid { mat, u, z: [0.0, top], cols: &cols, rows: &rows, win: &Win { frame: "Frame", deep: 0.34, bar: 0.085, ..WIN }, ..GRID });
        }
        piers(k, s, b, lit, [k.m.pick(1.1, 1.1, 0.0), top]);
        if k.m.mid() { for p in b.real(s) {
            let o = OUT + 0.17;
            let q = [if p[0] < 0.0 { s.u0(o) } else { p[0] - 0.05 }, if p[1] > s.l { s.u1(o) } else { p[1] + 0.05 }];
            k.pier(s, "Granite", q, [0.0, o], [0.0, 1.1], true);
        } }
    }
    // a carved band between the piers, right round
    let y = top + 0.62;
    for s in ss { for o in b.openings(s) {
        if k.m.near() { k.bx(s, "Cap", o, [0.0, 0.22], [top - 0.05, y], "klr"); for t in [0.2, 0.4, 0.6, 0.8] { let c = o[0] + (o[1] - o[0]) * t; k.bx(s, "Cap", [c - 0.13, c + 0.13], [0.22, 0.30], [top + 0.05, y - 0.08], "kb") } }
        else { k.quad(s, "Cap", o, [top - 0.05, y], k.m.pick(0.04, 0.04, MID + 0.03)) }
    } }
    top
}
