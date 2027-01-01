//! GABLE TOWER, after 550 Madison Avenue, New York, 1984: a granite tower with the calm of a tall cabinet. A very tall base with
//! one great round arch between square openings, a straight shaft of granite piers in groups, a row of tall windows under the
//! cornice, and one wide gable across the whole front that is a pitched roof from front to back. Shapes: the gable with a round
//! notch cut out of its ridge; the whole gable with a round window; a flat top under a deep cornice, over round-headed windows.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::f64::consts::PI;
use std::ops::Range;

const GH: f64 = 6.2;
const FL: f64 = 3.85;
/// how far a strong pier stands out, the panels between two floors and the glass stand back
const OUT: f64 = 0.70;
const BACK: f64 = 0.12;
const DEEP: f64 = 0.44;
/// a strong pier, a slim one, and the solid wall at a corner
const PIER: f64 = 1.20;
const SLIM: f64 = 0.52;
const END: f64 = 1.05;
const SILL: f64 = 0.78;
const HEAD: f64 = 3.02;

/// The groups of windows of a wall: how many, how wide each is from pier to pier, how many windows it has.
#[derive(Clone, Copy)]
struct Bays { n: usize, wide: f64, each: usize }
impl Bays {
    /// `odd`: one group is in the middle. `like`: as wide as those of the other front.
    fn of(l: f64, odd: bool, like: f64) -> Bays {
        let inner = l - 2.0 * END + PIER;
        let n = (1..=60usize).filter(|n| !odd || n % 2 == 1).min_by(|a, b| { let e = |n: usize| (inner / n as f64 / like).ln().abs(); e(*a).total_cmp(&e(*b)) }).unwrap_or(1);
        let wide = inner / n as f64;
        Bays { n, wide, each: (((wide - PIER + SLIM) / 1.86).round() as usize).clamp(1, 5) }
    }
    fn groups(&self) -> Vec<V2> { (0..self.n).map(|i| { let a = END + self.wide * i as f64; [a, a + self.wide - PIER] }).collect() }
    fn cols(&self) -> Vec<V2> { split(&self.groups(), self.each, SLIM) }
    fn piers(&self, s: &Side) -> Vec<V2> {
        let g = self.groups();
        (0..=self.n).map(|i| [if i == 0 { s.u0(OUT) } else { g[i - 1][1] }, if i == self.n { s.u1(OUT) } else { g[i][0] }]).collect()
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.42 - OUT, lot.d / 2.0 - 0.42 - OUT, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    // (a gable that would lie flat, on a broad low building, is none: the flat top stands there)
    let steep = pitch(&lot, [hw + OUT, hd + OUT], k.z(n) + 0.85);
    let flat = lot.shape == 3 || steep < 0.577;
    // a base as tall as the building asks for, but never taller than it is wide
    let mut base = if n >= 30 { 6 } else if n >= 22 { 5 } else if n >= 14 { 4 } else if n >= 8 { 3 } else if n >= 4 { 2 } else { 1 };
    while base > 2 && k.z(base) > slim * 1.12 { base -= 1 }
    k.foot(base);
    let ring = block([-hw, -hd, hw, hd], 0.0);
    let ss = sides(&ring);
    let front = Bays::of(ss[0].l, !flat, 6.1);
    let side = Bays::of(ss[1].l, false, front.wide.clamp(4.6, 7.0));
    let bays = [front, side];
    foot(&mut k, &ss, &lot, base, flat);
    let z = k.ledge(&ss, "Stone", k.z(base) - 0.55, 0.0, &[[0.30, PLINTH + 0.06], [0.22, PLINTH + 0.24], [0.16, PLINTH + 0.12]]);
    let crown = if lot.under { 0 } else if n - base >= 18 { 3 } else if n - base >= 7 { 2 } else if n - base >= 3 { 1 } else { 0 };
    for (i, s) in ss.iter().enumerate() { shaft(&mut k, s, &bays[i % 2], z, base..n - crown) }
    k.area(&ring, n);
    if lot.under { k.roof(&ring, k.z(n), 1.0, "Wall", "Stone", "Roof", true); return k.info }
    // the tall windows under the cornice
    let end = k.z(n) - 0.15;
    if crown > 0 {
        let y = k.z(n - crown);
        let y = k.ledge(&ss, "Stone", y - 0.22, 0.0, &[[0.34, OUT + 0.14]]);
        for (i, s) in ss.iter().enumerate() { attic(&mut k, s, &bays[i % 2], [y, end], n - crown..n, flat) }
    }
    k.info.eaves = k.z(n);
    if flat { cornice(&mut k, &ring, &ss, end); return k.info }
    let z = k.ledge(&ss, "Stone", end, 0.0, &[[0.42, OUT + 0.10], [0.24, OUT + 0.34], [0.34, OUT + 0.62]]);
    gable(&mut k, [hw + OUT, hd + OUT], z, steep, &lot);
    k.info
}

// ------------------------------------------------------------------------------------------------------------ the shaft
/// Some floors: windows between slim piers, with panels of the same granite between them, in groups between strong piers.
fn shaft(k: &mut Kit, s: &Side, b: &Bays, z0: f64, f: Range<i32>) {
    if f.is_empty() { return }
    let z = [z0, k.z(f.end)];
    let (cols, rows) = (b.cols(), k.rows(f.start, f.end, SILL, HEAD));
    if !k.m.near() {
        let win = Win { panes: Panes::One, frame: "Frame", deep: DEEP - 0.08, bar: k.m.pick(0.0, 0.07, 0.0), ..WIN };
        k.windows(s, &Grid { u: s.span(0.0), z, cols: &cols, rows: &rows, win: &win, apron: if k.m.l == 1 { "Panel" } else { "PanelF" }, ..GRID });
    } else {
        let behind = -DEEP - 0.02;
        let mut x = 0.0;
        for c in &cols { if c[0] - x < 0.9 { k.quad(s, "Wall", [x, c[0]], z, 0.0) } x = c[1] }
        for c in &cols {
            k.cheeks(s, "Wall", *c, [behind, 0.0], z);
            k.strip(s, "Wall", Some(*c), behind, 0.0, z[1], false);
            k.strip(s, "Wall", Some(*c), -BACK, 0.0, z[0], true);
            let mut y = z[0];
            for r in &rows {
                k.quad(s, "Panel", *c, [y, r[0]], -BACK);
                k.strip(s, "Stone", Some(*c), behind, -BACK, r[0], true);
                y = r[1];
                k.next();
                k.pane(s, "Glass", *c, [r[0] - 0.02, (r[1] + 0.35).min(z[1])], -DEEP, 0.0);
                if k.lean < 2 || s.street() {
                    k.quad(s, "Frame", *c, [r[0], r[0] + 0.10], -DEEP + 0.05);
                    k.quad(s, "Frame", *c, [r[0] + 0.72, r[0] + 0.79], -DEEP + 0.05);
                }
            }
            k.quad(s, "Panel", *c, [y, z[1]], -BACK);
        }
    }
    let p = b.piers(s);
    for p in &p { k.pier(s, "Wall", *p, [0.0, OUT], z, false) }
    if k.m.l == 2 && p.len() > 1 { k.cheeks(s, "Wall", [p[0][1], p[p.len() - 1][0]], [0.0, OUT], z) }
}
/// The floors under the cornice: tall openings, square between the slim piers or one round head to a group.
fn attic(k: &mut Kit, s: &Side, b: &Bays, z: V2, f: Range<i32>, round: bool) {
    let u = s.span(0.0);
    let holes: Vec<Hole> = if round { b.groups().iter().map(|g| { let g = if g[1] - g[0] > 2.0 { [g[0] + 0.12, g[1] - 0.12] } else { *g }; Hole { u: g, z: [z[0] + 0.35, z[1] - 0.45], arch: ((g[1] - g[0]) / 2.0).min((z[1] - z[0]) * 0.55) } }).collect() }
        else { b.cols().iter().map(|c| hole(*c, z[0] + 0.35, z[1] - 0.75)).collect() };
    let win = Win { panes: if round { Panes::Leaves(3) } else { Panes::One }, frame: "Bronze", bar: k.m.pick(0.10, 0.10, 0.0), sill: "", over: if round { Over::Ring("Stone", 0.26) } else { Over::None }, ..WIN };
    let rows: Vec<V2> = k.rows(f.start, f.end, 0.55, 3.25);
    k.tall(s, &Tall { mat: "Wall", back: "Bronze", u, z, w: 0.0, deep: 0.62, low: 0.0, win: &win }, &holes, &rows);
    let p = b.piers(s);
    for p in &p { k.pier(s, "Wall", *p, [0.0, OUT], z, false) }
    if k.m.l == 2 && p.len() > 1 { k.cheeks(s, "Wall", [p[0][1], p[p.len() - 1][0]], [0.0, OUT], z) }
    // the stone the piers carry
    if !round && k.m.l < 2 { k.bx(s, "Wall", s.span(OUT), [0.0, OUT], [z[1] - 0.62, z[1]], "kt") }
}

// ------------------------------------------------------------------------------------------------------------ round holes
/// The wall between a round hole and the square round it (`q`: half the square), `w` out.
fn rim(k: &mut Kit, s: &Side, mat: &str, c: V2, r: f64, q: f64, w: f64, n: usize) {
    for i in 0..4 {
        let a0 = PI / 2.0 * i as f64;
        let e = [(a0 + PI / 4.0).cos().signum() * q, (a0 + PI / 4.0).sin().signum() * q];
        let on = |a: f64| s.at(c[0] + a.cos() * r, w, c[1] + a.sin() * r);
        let at = |x: f64, y: f64| s.at(c[0] + x, w, c[1] + y);
        // (a fan from the corner, and what is left between the hole and the square's sides)
        let (d0, d1) = ([a0.cos().round(), a0.sin().round()], [(a0 + PI / 2.0).cos().round(), (a0 + PI / 2.0).sin().round()]);
        let mut p = vec![at(e[0], e[1]), at(d1[0] * q, d1[1] * q)];
        p.extend((0..=n).rev().map(|j| on(a0 + PI / 2.0 * j as f64 / n as f64)));
        p.push(at(d0[0] * q, d0[1] * q));
        for j in 1..p.len() - 1 { let t = [p[0], p[j], p[j + 1]]; let x = cross(sub(t[1], t[0]), sub(t[2], t[0])); if dot(x, x) > 1e-10 { k.m.poly(mat, &t) } }
    }
}
/// A round window: its ring, its deep side and its glass, with a cross of bronze.
fn oculus(k: &mut Kit, s: &Side, wall: &str, c: V2, r: f64, w: f64, deep: f64) {
    let n = k.m.pick(20, 10, 8);
    let on = |a: usize, r: f64, w: f64| { let t = 2.0 * PI * a as f64 / n as f64; s.at(c[0] + t.cos() * r, w, c[1] + t.sin() * r) };
    if k.m.l == 2 { k.pane(s, "Glass", [c[0] - r * 0.86, c[0] + r * 0.86], [c[1] - r * 0.86, c[1] + r * 0.86], w + 0.05, 0.0); return }
    k.pane(s, "Glass", [c[0] - r, c[0] + r], [c[1] - r, c[1] + r], w - deep, 0.05);
    let o = r * 1.0 + 0.10 + r * 0.14;
    for i in 0..n {
        k.m.quad(wall, on(i + 1, r, w), on(i + 1, r, w - deep - 0.02), on(i, r, w - deep - 0.02), on(i, r, w));
        k.m.quad("Stone", on(i, r, w + 0.12), on(i, o, w + 0.12), on(i + 1, o, w + 0.12), on(i + 1, r, w + 0.12));
        if k.m.near() { k.m.quad("Stone", on(i, o, w + 0.12), on(i, o, w), on(i + 1, o, w), on(i + 1, o, w + 0.12)); k.m.quad("Stone", on(i, r, w), on(i + 1, r, w), on(i + 1, r, w + 0.12), on(i, r, w + 0.12)) }
    }
    if k.m.near() { let b = 0.05 + r * 0.02; let f = w - deep + 0.04; k.quad(s, "Bronze", [c[0] - b, c[0] + b], [c[1] - r, c[1] + r], f); k.quad(s, "Bronze", [c[0] - r, c[0] + r], [c[1] - b, c[1] + b], f + 0.01) }
}

// ------------------------------------------------------------------------------------------------------------ the tops
/// How steep a gable on walls `h` (half their plan) can be whose foot is `z` up: steeper on a slender tower, less on a low broad one.
fn pitch(lot: &Lot, h: V2, z: f64) -> f64 {
    let tall = if lot.raised { f64::MAX } else { z * 0.24 };
    (0.74 + slender(h[0], z) * if lot.shape == 1 { 0.12 } else { 0.06 }).min(tall / h[0]).min(1.35 * h[1].max(5.0) / h[0])
}
fn slender(x: f64, z: f64) -> f64 { smooth((z / (2.0 * x) - 3.0) / 5.0) }
/// The gable: `h` half the plan of its walls, on its cornice at `z0`. Its face is a sunk field in a frame that follows the slopes,
/// the foot and the round notch or window.
fn gable(k: &mut Kit, h: V2, z0: f64, steep: f64, lot: &Lot) {
    let [x, y] = h;
    let ss = sides(&block([-x, -y, x, y], 0.0));
    let over = 0.34;
    let notch = lot.shape == 1;
    let rise = steep * (x + over);
    let top = |u: f64| z0 + steep * (x + over - (u - x).abs());
    // the round notch: more than half a circle is open, its ends meet the slopes
    let r = (x * (0.32 + 0.03 * slender(x, z0))).min(0.44 * rise);
    let q = 25f64.to_radians();
    let c = [x, top(x + r * q.cos()) - r * q.sin()];
    let on = |t: f64, r: f64| [c[0] + t.cos() * r, c[1] + t.sin() * r];
    // the frame: as wide along the slopes as round the notch; the field lies `deep` behind it
    let b = cl(x * 0.075, 0.42, 1.5);
    let far = r + b;
    let foot = (z0 + b).max(c[1] - far * 0.97);
    let low = move |u: f64| top(u) - b * (1.0 + steep * steep).sqrt();
    let u1 = (foot - low(0.0)) / steep;
    let deep = if k.m.mid() { cl(b * 0.42, 0.24, 0.55) } else { 0.0 };
    // where the notch's frame meets the foot, and where it meets the frame of the slope
    let a1 = PI + ((c[1] - foot) / far).clamp(-1.0, 1.0).asin();
    let (mut a0, mut hi) = (PI - 0.6, a1);
    for _ in 0..40 { let m = (a0 + hi) / 2.0; let p = on(m, far); if p[1] > low(p[0]) { a0 = m } else { hi = m } }
    let (few, half) = (k.m.pick(7, 4, 2), k.m.pick(10, 6, 3));
    let part = |a: f64, b: f64, n: usize, r: f64| -> Vec<V2> { (0..=n).map(|i| on(a + (b - a) * i as f64 / n as f64, r)).collect() };
    let (ring, field) = (part(PI - q, a1, few, r), part(a0, a1, few, far));
    let bowl = part(a1, 3.0 * PI - a1, half, r);
    let mut arc = ring.clone();
    arc.extend(&bowl[1..]);
    arc.extend(ring.iter().rev().skip(1).map(|p| [2.0 * x - p[0], p[1]]));
    let n = arc.len() - 1;
    let thick = cl(x * 0.058, 0.45, 1.15);
    let (rake, inner) = (0.62, -0.75);
    for s in [&ss[0], &ss[2]] {
        // (a face of the left half and the same of the right one)
        let both = |k: &mut Kit, mat: &str, p: &[V2], w: f64| {
            let v: Vec<V3> = p.iter().map(|p| s.at(p[0], w, p[1])).collect();
            k.m.poly(mat, &v);
            let v: Vec<V3> = p.iter().rev().map(|p| s.at(2.0 * x - p[0], w, p[1])).collect();
            k.m.poly(mat, &v);
        };
        // (the edge of the field from `a` to `b`, the field on the right hand)
        let edge = |k: &mut Kit, a: V2, b: V2| {
            k.m.quad("Stone", s.at(a[0], 0.0, a[1]), s.at(a[0], -deep, a[1]), s.at(b[0], -deep, b[1]), s.at(b[0], 0.0, b[1]));
            let m = |p: V2, w: f64| s.at(2.0 * x - p[0], w, p[1]);
            k.m.quad("Stone", m(b, 0.0), m(b, -deep), m(a, -deep), m(a, 0.0));
        };
        let (t0, p1) = ([0.0, top(0.0)], [u1, foot]);
        if notch {
            let (l, m) = (ring.len() - 1, field[few]);
            both(k, "Wall", &[[0.0, z0], [m[0], z0], m, p1, t0], 0.0);
            both(k, "Wall", &[t0, p1, field[0], ring[0]], 0.0);
            for i in 0..few { both(k, "Wall", &[ring[i], field[i], field[i + 1], ring[i + 1]], 0.0) }
            both(k, "Wall", &[[m[0], z0], [ring[l][0], z0], ring[l], m], 0.0);
            for p in bowl.windows(2) { k.m.poly("Wall", &[s.at(p[0][0], 0.0, z0), s.at(p[1][0], 0.0, z0), s.at(p[1][0], 0.0, p[1][1]), s.at(p[0][0], 0.0, p[0][1])]) }
            for i in 0..few { both(k, "Panel", &[p1, field[i + 1], field[i]], -deep) }
            if deep > 0.0 { edge(k, m, p1); edge(k, p1, field[0]); for i in 0..few { edge(k, field[i], field[i + 1]) } }
            slab(k, s, [-rake, top(-rake)], arc[0], [inner, rake], thick);
            slab(k, s, arc[n], [2.0 * x + rake, top(-rake)], [inner, rake], thick);
            k.coping(s, "Stone", &arc, [inner, rake], thick * 0.72);
        } else {
            let (o, half) = ([x, z0 + rise * 0.41], cl(x * 0.165, 0.70, 3.3).min(rise * 0.23));
            let sq = half * 1.02;
            let a = x - sq;
            both(k, "Wall", &[[0.0, z0], [x, z0], [x, foot], p1, t0], 0.0);
            both(k, "Wall", &[t0, p1, [x, low(x)], [x, top(x)]], 0.0);
            both(k, "Panel", &[p1, [a, foot], [a, low(a)]], -deep);
            if k.m.l == 2 { both(k, "Panel", &[[a, foot], [x, foot], [x, low(x)], [a, low(a)]], -deep) }
            else { k.quad(s, "Panel", [a, x + sq], [foot, o[1] - sq], -deep); both(k, "Panel", &[[a, o[1] + sq], [x, o[1] + sq], [x, low(x)], [a, low(a)]], -deep); rim(k, s, "Panel", o, half, sq, -deep, k.m.pick(5, 3, 2)) }
            if deep > 0.0 { edge(k, [x, foot], p1); edge(k, p1, [x, low(x)]) }
            oculus(k, s, "Panel", o, half, -deep, 0.55);
            slab(k, s, [-rake, top(-rake)], [x, top(x)], [inner, rake], thick);
            slab(k, s, [x, top(x)], [2.0 * x + rake, top(-rake)], [inner, rake], thick);
        }
        // a second, smaller moulding under the first
        if k.m.near() {
            let e = if notch { arc[0] } else { [x, top(x)] };
            let d = thick * 0.42;
            slab(k, s, [0.0, top(0.0) - d], [e[0], e[1] - d], [-0.02, rake * 0.42], d);
            slab(k, s, [2.0 * x - e[0], e[1] - d], [2.0 * x, top(0.0) - d], [-0.02, rake * 0.42], d);
        }
    }
    // the slopes between their stone kerbs, with upright seams and laps, and the trough along the ridge
    let to = if notch { arc[0] } else { [x, top(x)] };
    let (e, y1) = ([-over, z0], y - 0.3);
    let y2 = y + inner - 0.01;
    let up = norm([e[1] - to[1], 0.0, to[0] - e[0]]);
    let len = (to[0] - e[0]).hypot(to[1] - e[1]);
    let run = [(to[0] - e[0]) / len, (to[1] - e[1]) / len];
    for d in [1.0, -1.0] {
        let v = |t: f64, yy: f64, w: f64| [(x - e[0] - run[0] * t - up[0] * w) * d, yy * d, e[1] + run[1] * t + up[2] * w];
        k.m.quad("Slope", v(0.0, -y1, 0.0), v(0.0, y1, 0.0), v(len, y1, 0.0), v(len, -y1, 0.0));
        let n = (2.0 * y2 / k.m.pick(1.05, 2.1, 4.2)).round().max(2.0) as usize;
        let mark = |i: usize| -y2 + 2.0 * y2 * i as f64 / n as f64;
        for i in 1..n {
            let (yy, t, w) = (mark(i), k.m.pick(0.075, 0.17, 0.36), k.m.pick(0.17, 0.06, 0.08));
            k.m.quad("Seam", v(0.1, yy - t, w), v(0.1, yy + t, w), v(len, yy + t, w), v(len, yy - t, w));
            if k.m.near() { k.m.quad("Seam", v(0.1, yy - t, 0.0), v(0.1, yy - t, w), v(len, yy - t, w), v(len, yy - t, 0.0)); k.m.quad("Seam", v(0.1, yy + t, w), v(0.1, yy + t, 0.0), v(len, yy + t, 0.0), v(len, yy + t, w)) }
        }
        if k.m.near() && k.lean < 2 { for i in 0..n { let mut t = if i % 2 == 0 { 2.2 } else { 3.8 }; while t < len - 1.0 { k.m.quad("Seam", v(t, mark(i) + 0.075, 0.03), v(t, mark(i + 1) - 0.075, 0.03), v(t + 0.09, mark(i + 1) - 0.075, 0.03), v(t + 0.09, mark(i) + 0.075, 0.03)); t += 3.2 } } }
        // the kerb at the eaves with the gutter behind it, and the one along the top
        let kerb = |k: &mut Kit, u: V2, z: V2| { let (a, b) = ((x - u[0]) * d, (x - u[1]) * d); k.m.bx("Stone", a.min(b), -y2, z[0], a.max(b), y2, z[1], "b") };
        if k.m.mid() { kerb(k, [-0.60, -0.28], [z0, z0 + 0.46]) }
        if notch { kerb(k, [to[0] - 0.55, to[0] + 0.02], [top(to[0] - 0.55) - 0.05, to[1] + 0.26]) }
    }
    if notch {
        let v = |p: V2, yy: f64| [p[0] - x, yy, p[1]];
        for p in arc.windows(2) { k.m.quad("Trough", v(p[0], -y1), v(p[1], -y1), v(p[1], y1), v(p[0], y1)) }
        // (stone ribs across it)
        if k.m.near() && k.lean < 2 { let n = (2.0 * y2 / 3.15).round().max(1.0) as usize; for i in 1..n { let yy = -y2 + 2.0 * y2 * i as f64 / n as f64; for j in 0..arc.len() - 1 { let g = |p: V2| { let l = (p[0] - c[0]).hypot(p[1] - c[1]); [c[0] + (p[0] - c[0]) * (1.0 - 0.07 / l), c[1] + (p[1] - c[1]) * (1.0 - 0.07 / l)] }; let (a, b) = (g(arc[j]), g(arc[j + 1])); k.m.quad("Stone", v(a, yy - 0.13), v(b, yy - 0.13), v(b, yy + 0.13), v(a, yy + 0.13)) } } }
    }
    else if k.m.mid() { let t = top(x); k.m.bx("Stone", -0.28, -y2, t - 0.2, 0.28, y2, t + 0.20, "b") }
}
/// A sloping moulding on a wall from `a` to `b` (along it, up), `t` thick, between `w[0]` and `w[1]` out; its ends are upright.
fn slab(k: &mut Kit, s: &Side, a: V2, b: V2, w: V2, t: f64) {
    let q = |p: V2, up: f64, w: f64| s.at(p[0], w, p[1] + up);
    k.m.quad("Stone", q(a, 0.0, w[1]), q(b, 0.0, w[1]), q(b, t, w[1]), q(a, t, w[1]));
    k.m.quad("Stone", q(a, t, w[1]), q(b, t, w[1]), q(b, t, w[0]), q(a, t, w[0]));
    if !k.m.mid() { return }
    k.m.quad("Stone", q(b, 0.0, w[0]), q(a, 0.0, w[0]), q(a, t, w[0]), q(b, t, w[0]));
    k.m.quad("Stone", q(a, 0.0, w[0]), q(b, 0.0, w[0]), q(b, 0.0, w[1]), q(a, 0.0, w[1]));
    k.m.quad("Stone", q(a, 0.0, w[0]), q(a, 0.0, w[1]), q(a, t, w[1]), q(a, t, w[0]));
    k.m.quad("Stone", q(b, 0.0, w[1]), q(b, 0.0, w[0]), q(b, t, w[0]), q(b, t, w[1]));
}
/// The flat top: a deep cornice on brackets, and a plain parapet behind it.
fn cornice(k: &mut Kit, ring: &[V2], ss: &[Side], z: f64) {
    let slim = ss[0].l.min(ss[1].l);
    let out = cl(slim * 0.055, 0.75, 1.25) + OUT;
    let y = k.ledge(ss, "Stone", z, 0.0, &[[0.50, OUT + 0.08], [0.22, OUT + 0.24]]);
    let h = cl(slim * 0.035, 0.5, 0.9);
    // the frieze under it, with a bracket every metre or two
    for s in ss { k.quad(s, "Wall", s.span(OUT), [y, y + h], OUT) }
    if k.m.mid() { for s in ss {
        let (a, b) = (s.u0(OUT) + 0.35, s.u1(OUT) - 0.35);
        let n = ((b - a) / k.m.pick(1.25, 2.5, 1.0)).round().max(1.0) as usize;
        let at: Vec<f64> = (0..=n).map(|i| a + (b - a) * i as f64 / n as f64).collect();
        k.row(s, "Stone", &at, OUT, y + 0.06, [0.42, h - 0.06, out - OUT - 0.12]);
    } }
    let top = k.ledge(ss, "Stone", y + h, 0.0, &[[0.34, out], [0.26, out + 0.16], [0.22, out + 0.30]]);
    let roof = k.z(k.n);
    k.roof(ring, roof, top - roof + 0.75, "Wall", "Stone", "Roof", false);
}

// ------------------------------------------------------------------------------------------------------------ the base
/// How far the base stands in front of the wall over it.
const PLINTH: f64 = OUT + 0.10;
/// The granite base. 1: a lobby its whole height; 2: shops with offices over them; 3: an open walk behind the piers. `flat`: the
/// openings all alike, with square heads, and the arch over the door alone.
fn foot(k: &mut Kit, ss: &[Side], lot: &Lot, base: i32, flat: bool) {
    let ground = lot.ground;
    let top = k.z(base) - 0.55;
    let w = PLINTH;
    let slim = ss[0].l.min(ss[1].l);
    let l0 = ss[0].l;
    // the great arch, about a quarter of the front, half a circle at its head
    let wide = cl(l0 * 0.27, 3.0, 11.0).min(top * if flat { 0.42 } else { 0.50 });
    let r = wide / 2.0;
    let crown = top - cl(top * 0.07, 0.55, 1.5);
    let spring = crown - r;
    let head = if base > 1 { spring.max(4.2).min(top - 0.9) } else { top - 0.7 };
    let walk = if ground == 3 && slim > 15.0 { cl(slim * 0.13, 2.2, 3.6) } else { 0.0 };
    for (j, s) in ss.iter().enumerate() {
        let u = s.span(w);
        let plan = |a: f64, b: f64| -> Vec<V2> { let n = ((b - a + 1.5) / 4.9).round().max(1.0); let one = (b - a + 1.5) / n; (0..n as usize).map(|i| { let x = a + one * i as f64; [x, x + one - 1.5] }).filter(|c| c[1] - c[0] > 0.9).collect() };
        if !s.street() {
            let cols: Vec<V2> = plan(1.5, s.l - 1.5).iter().flat_map(|c| split(&[*c], if c[1] - c[0] > 2.6 { 2 } else { 1 }, 0.6)).collect();
            let rows = [vec![[1.2, 4.6]], k.rows(1, base, SILL, HEAD).into_iter().filter(|r| r[1] < top - 0.3).collect()].concat();
            k.windows(s, &Grid { mat: "Base", u, z: [0.0, top], w, cols: &cols, rows: &rows, win: &Win { panes: Panes::One, frame: "Bronze", deep: 0.36, bar: 0.09, ..WIN }, ..GRID });
            continue;
        }
        let main = s.main();
        let m = s.l / 2.0;
        // (a wide pier on either side of the arch)
        let side = cl(l0 * 0.045, 1.0, 1.9);
        let cols: Vec<V2> = if main { let a = m - r - side; if a - 1.4 > 1.0 { let v = plan(1.4, a); let o: Vec<V2> = v.iter().rev().map(|c| [s.l - c[1], s.l - c[0]]).collect(); [v, o].concat() } else { vec![] } } else { plan(1.4, s.l - 1.4) };
        let holes: Vec<Hole> = cols.iter().map(|c| hole(*c, 0.0, head)).collect();
        // round windows over the openings, where there is wall enough
        let blank = top - head;
        let eye = cl(blank * 0.17, 0.55, 1.05).min((cols.first().map_or(0.0, |c| c[1] - c[0])) * 0.36);
        let eyes: Vec<V2> = if blank > 3.0 && !flat && k.m.mid() { cols.iter().map(|c| [(c[0] + c[1]) / 2.0, head + blank * 0.50]).collect() } else { vec![] };
        let mut all = holes.clone();
        for e in &eyes { let c = cols.iter().find(|c| c[0] < e[0] && c[1] > e[0]).unwrap(); all.push(hole(*c, e[1] - eye, e[1] + eye)) }
        if main { all.push(hole([m - r, m + r], 0.0, crown)) }
        k.panel(s, "Base", u, [0.0, top], w, &all);
        for e in &eyes {
            let c = cols.iter().find(|c| c[0] < e[0] && c[1] > e[0]).unwrap();
            let z = [e[1] - eye, e[1] + eye];
            k.quad(s, "Base", [c[0], e[0] - eye], z, w); k.quad(s, "Base", [e[0] + eye, c[1]], z, w);
            rim(k, s, "Base", *e, eye * 0.96, eye, w, k.m.pick(5, 2, 2));
            oculus(k, s, "Base", *e, eye * 0.96, w, 0.5);
        }
        // the walk behind the piers: from the first opening of the street to the last
        let deep = if walk > 0.0 { walk } else { 1.15 };
        if walk > 0.0 {
            let mut edge: Vec<V2> = cols.clone();
            if main { edge.push([m - r, m + r]) }
            edge.sort_by(|a, b| a[0].total_cmp(&b[0]));
            // (it goes on round the corner of two streets, and ends at a wall where a back begins)
            let open = [ss[(j + 3) % 4].street(), ss[(j + 1) % 4].street()];
            let (t, back, last) = (w - 1.1, w - deep, edge.len() - 1);
            let ends = |o: f64| [if open[0] { s.u0(o) } else { edge[0][0] }, if open[1] { s.u1(o) } else { edge[last][1] }];
            let (g, f) = (ends(back), ends(t));
            k.pane(s, "Lobby", g, [-0.05, head + 0.05], back, 0.0);
            k.m.quad("Base", s.at(f[0], t, head), s.at(g[0], back, head), s.at(g[1], back, head), s.at(f[1], t, head));
            for (i, (u, left)) in [(edge[0][0], true), (edge[last][1], false)].into_iter().enumerate() { if !open[i] { let q = [s.at(u, w, 0.0), s.at(u, back, 0.0), s.at(u, back, head), s.at(u, w, head)]; if left { k.m.poly("Base", &q) } else { k.m.poly("Base", &[q[1], q[0], q[3], q[2]]) } } }
            for c in &edge { k.cheeks(s, "Base", *c, [t, w], [0.0, head]) }
            for c in &cols { k.strip(s, "Base", Some(*c), t, w, head, false) }
            let mut x = f[0];
            for c in edge.iter().chain([&[f[1], f[1]]]) { if c[0] - x > 0.02 { k.m.quad("Base", s.at(c[0], t, 0.0), s.at(x, t, 0.0), s.at(x, t, head), s.at(c[0], t, head)) } x = c[1] }
            if k.m.mid() { screen(k, s, g, [0.0, head], back + 0.06, 1.9, if k.m.near() { 3.6 } else { 7.0 }) }
        }
        for (i, h) in holes.iter().enumerate() {
            if walk > 0.0 { continue }
            let back = w - deep;
            k.cheeks(s, "Base", h.u, [back - 0.05, w], h.z);
            k.strip(s, "Base", Some(h.u), back - 0.05, w, h.z[1], false);
            if ground == 2 && base > 1 {
                let y = GH - 0.55;
                k.shop(s, &hole(h.u, 0.0, y), w, "Base", &Shop { frame: "Bronze", foot: "Foot", board: "Board", awning: "Awning", deep: 0.55, pane: 1.4, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 }));
                // the floors over it, in bronze
                let f = w - 0.62;
                k.bx(s, "Bronze", h.u, [f - 0.02, w - 0.20], [y, y + 0.30], "klr");
                k.quad(s, "Bronze", h.u, [y + 0.3, head], f);
                let mut z = y + 0.42;
                let mut fl = 1;
                while z + 1.2 < head { let to = (k.z(fl) + FL - 0.55).min(head - 0.12); if to - z > 0.9 { k.next(); k.pane(s, "Glass", [h.u[0] + 0.10, h.u[1] - 0.10], [z, to], f + 0.03, 0.0); if k.m.near() { let c = h.mid(); let n = ((h.w()) / 1.5).round().max(1.0) as usize; for j in 1..n { let x = h.u[0] + h.w() * j as f64 / n as f64; k.quad(s, "Bronze", [x - 0.05, x + 0.05], [z, to], f + 0.06) } let _ = c; } } z = to + 0.55; fl += 1 }
            } else if ground == 2 { k.shop(s, h, w, "Base", &Shop { frame: "Bronze", foot: "Foot", board: "Board", awning: "Awning", deep: 0.55, ..SHOP }, Some(0.3)) }
            else {
                k.pane(s, "Lobby", h.u, [0.0, h.z[1]], back, 0.05);
                if k.m.mid() { screen(k, s, h.u, h.z, back + 0.06, 1.5, if k.m.near() { 3.2 } else { 6.4 }) }
            }
        }
        if main { arch(k, s, m, r, crown, w, if walk > 0.0 { deep } else { 1.9f64.min(slim * 0.12) }, walk > 0.0, head) }
        // a dark foot to every pier, and a course where the arch springs
        if k.m.mid() {
            let mut gaps: Vec<V2> = cols.clone();
            if main { gaps.push([m - r, m + r]) }
            gaps.sort_by(|a, b| a[0].total_cmp(&b[0]));
            let mut x = u[0];
            for g in gaps.iter().chain([&[u[1], u[1]]]) {
                let e = |v: f64, o: f64| if v <= u[0] + 1e-6 { s.u0(w + o) } else if v >= u[1] - 1e-6 { s.u1(w + o) } else { v };
                if g[0] - x > 0.05 { k.bx(s, "Foot", [e(x, 0.07), e(g[0], 0.07)], [w, w + 0.07], [0.0, 0.85], "kb") }
                x = g[1];
            }
            if !flat || !main { let (a, b) = if main { ([u[0], m - r], [m + r, u[1]]) } else { ([u[0], u[1]], [0.0, 0.0]) }; for c in [a, b] { if c[1] - c[0] > 0.2 { let e = |v: f64, o: f64| if v <= u[0] + 1e-6 { s.u0(w + o) } else if v >= u[1] - 1e-6 { s.u1(w + o) } else { v }; k.bx(s, "Stone", [e(c[0], 0.10), e(c[1], 0.10)], [w, w + 0.10], [head + 0.05, head + 0.40], "k") } } }
        }
    }
}
/// Bronze bars in front of a sheet of glass, about `wide` and `high` apart.
fn screen(k: &mut Kit, s: &Side, u: V2, z: V2, w: f64, wide: f64, high: f64) {
    let (n, m) = (((u[1] - u[0]) / wide).round().max(1.0) as usize, ((z[1] - z[0]) / high).round().max(1.0) as usize);
    let t = k.m.pick(0.06, 0.10, 0.1);
    for i in 0..=n { let x = u[0] + (u[1] - u[0]) * i as f64 / n as f64; k.quad(s, "Bronze", [x - t, x + t], z, w) }
    for j in 1..=m { let y = z[0] + (z[1] - z[0]) * j as f64 / m as f64; k.quad(s, "Bronze", u, [y - t * 1.4, y + t * 1.4], w + 0.01) }
}
/// The great arch in the middle of the front, with the door in its bronze screen. `open`: the walk goes through behind it.
#[allow(clippy::too_many_arguments)]
fn arch(k: &mut Kit, s: &Side, m: f64, r: f64, crown: f64, w: f64, deep: f64, open: bool, head: f64) {
    let spring = crown - r;
    let n = k.m.pick(12, 6, 4);
    let on = |i: usize, r: f64, w: f64| { let t = PI * i as f64 / (2 * n) as f64; s.at(m - t.cos() * r, w, spring + t.sin() * r) };
    for i in 0..2 * n {
        // the wall round its head, and the side of the hole
        let c = s.at(if i < n { m - r } else { m + r }, w, crown);
        k.m.poly("Base", &[c, on(i, r, w), on(i + 1, r, w)]);
        k.m.quad("Base", on(i + 1, r, w), on(i, r, w), on(i, r, w - deep), on(i + 1, r, w - deep));
        // its ring of stone
        let t = cl(r * 0.13, 0.28, 0.62);
        k.m.quad("Stone", on(i, r, w + 0.14), on(i + 1, r, w + 0.14), on(i + 1, r + t, w + 0.14), on(i, r + t, w + 0.14));
        if k.m.near() { k.m.quad("Stone", on(i, r + t, w + 0.14), on(i + 1, r + t, w + 0.14), on(i + 1, r + t, w), on(i, r + t, w)); k.m.quad("Stone", on(i + 1, r, w + 0.14), on(i, r, w + 0.14), on(i, r, w), on(i + 1, r, w)) }
    }
    let back = w - deep;
    let low = if open { head.min(spring) } else { 0.0 };
    k.cheeks(s, "Base", [m - r, m + r], [back, w], [low, spring]);
    k.pane(s, "Lobby", [m - r, m + r], [0.0, crown], back + 0.02, 0.0);
    if k.m.mid() {
        screen(k, s, [m - r, m + r], [0.0, crown], back + 0.08, 1.7, if k.m.near() { 3.4 } else { 6.8 });
        k.quad(s, "Bronze", [m - r, m + r], [spring - 0.22, spring + 0.22], back + 0.10);
    }
    k.doorway(s, m, (r * 0.62).clamp(1.15, 2.2), back + 0.1, 4.4, 0.35, "Bronze");
    if k.m.near() { k.lamps(s, &[m - r - 0.55, m + r + 0.55], w, 2.6) }
}
