//! GILT CROWN, after the American Radiator Building, 40 West 40th Street, New York (Hood and Fouilhoux, 1924): one slim
//! dark shaft of brick with cut corners, piers that run its whole height, polished granite and bronze on the street, and
//! gold only at the very top. A portal in a gold frame on each street, and on a broad low one a single low gold crown. One
//! shape, one street level; as a wing (`Lot::under`) the same street level and wall, straight up to a parapet. Every size
//! goes by the shaft's narrow side, never by the height.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.2;
const FL: f64 = 3.55;
/// the floors of the street level: the same in the smallest and the tallest, and in a wing
const TALL: i32 = 2;
/// the glass of a floor: from, to; how far behind the wall it stands, and the brick under a window
const SILL: f64 = 0.92;
const HEAD: f64 = 2.98;
const DEEP: f64 = 0.42;
const SPAN: f64 = -0.16;

/// A rectangle with its four corners cut, `c` along each side.
fn oct(r: [f64; 4], c: f64) -> Vec<V2> { if c < 0.05 { return block(r, 0.0) } let [x0, y0, x1, y1] = r; vec![[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]] }

/// The bays: how far apart on the fronts that look south and north, and east and west, whether one stands in the middle, and
/// half the width of the pair of windows in each. The same grid from the street to the crown.
#[derive(Clone, Copy)]
struct Bays { at: V2, odd: [bool; 2], half: f64 }
impl Bays {
    fn new(x: f64, y: f64) -> Bays {
        let n = |l: f64| ((l - 1.3) / cl(l * 0.12, 2.9, 3.5)).round().max(1.0);
        let one = |l: f64| ((l - 1.3) / n(l)).min(3.9);
        Bays { at: [one(x), one(y)], odd: [n(x) as i32 % 2 == 1, n(y) as i32 % 2 == 1], half: (one(x).min(one(y)) / 2.0 - 0.52).min(1.22) }
    }
    /// the middles of the bays that fit on a wall, and half the width of their windows
    fn on(&self, s: &Side, end: f64) -> (Vec<f64>, f64) {
        // (a cut corner has the same pair of windows, or is all brick where that would not fit)
        if s.cut() { return if s.l > 3.0 { (vec![s.l / 2.0], self.half.min(s.l / 2.0 - 0.5)) } else { (vec![], 0.0) } }
        let i = (s.o[0].abs() > 0.5) as usize;
        let (p, first) = (self.at[i], if self.odd[i] { 0.0 } else { 0.5 });
        let n = (((s.l / 2.0 - end - self.half) / p - first) + 1e-6).floor() as i32;
        if n < 0 { return (if self.odd[i] { vec![] } else { vec![s.l / 2.0] }, (s.l / 2.0 - end).clamp(0.4, self.half)) }
        let m: Vec<f64> = if self.odd[i] { (-n..=n).map(|j| s.l / 2.0 + j as f64 * p).collect() } else { (-n - 1..=n).map(|j| s.l / 2.0 + (j as f64 + 0.5) * p).collect() };
        (m, self.half)
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.45, lot.d / 2.0 - 0.45, (lot.floors as i32).max(TALL));
    k.foot(TALL);
    k.info.eaves = k.z(n);
    let q = [-hw, -hd, hw, hd];
    let br = brick(&k);
    if lot.under {
        // a wing: the whole of it one block
        let (b, ring) = (Bays::new(2.0 * hw, 2.0 * hd), block(q, 0.0));
        let z = street(&mut k, &b, &ring, false);
        for s in sides(&ring) { wall(&mut k, &b, &s, z, TALL..n, true) }
        let top = k.z(n);
        let y = k.ledge(&sides(&ring), "Gold", top - 0.10, 0.0, &[[0.16, 0.10], [0.24, 0.20]]);
        roof(&mut k, &ring, top, y - top + 0.75, br, "Gold", "Roof", false);
        k.area(&ring, n);
        return k.info;
    }
    // the base, and the shaft one step inside it
    let slim = lot.w.min(lot.d);
    let step = cl(slim * 0.045, 0.85, 2.3);
    let a = grow(q, -step);
    let ww = 2.0 * (hw.min(hd) - step);
    let c = cl(ww * 0.13, 1.75, 4.4);
    let b = Bays::new(a[2] - a[0] - 2.0 * c, a[3] - a[1] - 2.0 * c);
    let base = if n < 30 { 3 } else if n < 55 { 4 } else { 5 };
    let ring = block(q, 0.0);
    let z = street(&mut k, &b, &ring, true);
    for s in sides(&ring) { wall(&mut k, &b, &s, z, TALL..base, false) }
    let top = k.z(base);
    let y = k.ledge(&sides(&ring), "Granite", top - 0.15, 0.0, &[[0.20, 0.12], [0.20, 0.24]]);
    roof(&mut k, &ring, top, y - top + 0.8, br, "Granite", "Roof", true);
    k.area(&ring, base);
    // the steps at the top, in floors: none on a broad low one, one on a low tower, two on a tall one, the upper one shorter
    let broad = n < 48 && k.z(n) < 5.2 * ww;
    let fl = |t: f64, lo: f64, hi: f64| cl(ww * t / FL, lo, hi).round() as i32;
    let up = if broad { vec![] } else if n < 48 || k.z(n) < 5.6 * ww { vec![fl(0.48, 3.0, 7.0).min((n as f64 * 0.17).round() as i32).max(3)] } else { let (p, q) = (fl(0.62, 4.0, 8.0), fl(0.38, 3.0, 5.0)); let most = (n as f64 * 0.23).round() as i32; if p + q > most { vec![(most - most * 2 / 5).max(3), (most * 2 / 5).max(3)] } else { vec![p, q] } };
    let mut f0 = base;
    let main = n - up.iter().sum::<i32>();
    let set = cl(ww * 0.075, 1.25, 3.0) * if up.len() == 1 { 1.2 } else { 1.0 };
    let last = up.len();
    let mut r = a;
    for i in 0..=last {
        let f1 = if i == 0 { main } else { f0 + up[i - 1] };
        r = grow(a, -set * i as f64);
        // (the cut corners get a little smaller with each step, so that they keep their share of it)
        let cut = c - 0.25 * i as f64;
        let ring = oct(r, cut);
        let ss = sides(&ring);
        // (a step has its own bays, or its ends would be blank)
        let b = if i == 0 { b } else { Bays::new(r[2] - r[0] - 2.0 * cut, r[3] - r[1] - 2.0 * cut) };
        let z0 = k.z(f0);
        for s in &ss { wall(&mut k, &b, s, z0, f0..f1, true) }
        let top = k.z(f1);
        // gold at the shaft's top, and thinner under the crown; the step between them only has a line of it, and a broad low
        // one has its gold in the crown alone
        let gold = !broad && (i == 0 || i == last);
        let g: &[V2] = if broad { &[[0.30, 0.12], [0.50, 0.26]] } else if i == 0 { &[[0.24, 0.12], [0.44, 0.28], [0.14, 0.16]] } else if gold { &[[0.18, 0.10], [0.30, 0.22]] } else { &[[0.30, 0.12]] };
        let y = k.ledge(&ss, if broad { br } else { "Gold" }, top - 0.10, 0.0, g);
        let cap = if gold { "Gold" } else { br };
        roof(&mut k, &ring, top, y - top + 0.55, br, cap, "Roof", true);
        if gold { tips(&mut k, &b, &ss, y + 0.55, cl(ww * 0.045, 0.9, 1.9) * if i == 0 { 1.0 } else { 0.8 }) }
        k.area(&ring, f1 - f0);
        f0 = f1;
    }
    crown(&mut k, r, c - 0.25 * last as f64, ww, n, broad);
    k.info
}
/// `Kit::roof`, with an underside to its coping, or the street would see the sky between it and the wall.
#[allow(clippy::too_many_arguments)]
fn roof(k: &mut Kit, ring: &[V2], z: f64, h: f64, wall: &str, cap: &str, deck: &str, under: bool) {
    k.roof(ring, z, h, wall, cap, deck, under);
    if k.m.near() { for s in sides(ring) { k.strip(&s, cap, None, 0.0, 0.06, z + h - 0.02, false) } }
}
/// the brick as this level of detail has it: from far away the piers' shade is in its colour
fn brick(k: &Kit) -> &'static str { k.m.pick("Brick", "Brick", "BrickF") }

/// A front of some floors: piers of brick the whole height, a pair of windows in every bay over a panel of the same brick.
fn wall(k: &mut Kit, b: &Bays, s: &Side, z0: f64, f: Range<i32>, piers: bool) {
    let (u, top, mat) = (s.span(0.0), k.z(f.end), brick(k));
    if f.is_empty() { k.quad(s, mat, u, [z0, top], 0.0); return }
    let (at, h) = b.on(s, 0.62);
    let head = k.z(f.end - 1) + HEAD;
    if at.is_empty() { k.quad(s, mat, u, [z0, top], 0.0); return }
    let low = z0.max(k.z(f.start) + SILL - 0.55);
    // what stands between the bays, and the wall over and under them
    let mut x = u[0];
    for m in &at { k.quad(s, mat, [x, m - h], [z0, top], 0.0); x = m + h }
    k.quad(s, mat, [x, u[1]], [z0, top], 0.0);
    let (n, near) = (k.n, k.m.near());
    let long = 1.6 * (2 * at.len() + 64) as f64;
    let v = |z: f64| 3.55 * if z < GH { z / GH } else { 1.0 + (z - GH) / FL };
    for (i, m) in at.iter().enumerate() {
        let c = [m - h, m + h];
        k.quad(s, mat, c, [z0, low], 0.0);
        k.quad(s, mat, c, [head, top], 0.0);
        let x = 1.6 * (2 * i + 1) as f64;
        let wide = 3.2; // (a room behind each of the two windows)
        k.m.quad_uv("Glass", s.at(c[0], -DEEP, low), s.at(c[1], -DEEP, low), s.at(c[1], -DEEP, head), s.at(c[0], -DEEP, head), [[x, v(low)], [x + wide, v(low)], [x + wide, v(head)], [x, v(head)]], [long, 3.55 * (n + 5) as f64]);
        k.cheeks(s, mat, c, [-DEEP, 0.0], [low, head]);
        if near { k.strip(s, mat, Some(c), -DEEP, 0.0, head, false) }
        // the post between the two windows
        if k.m.mid() { if near { k.bx(s, "Frame", [m - 0.09, m + 0.09], [-DEEP, -0.22], [low, head], "kbt") } else { k.quad(s, "Frame", [m - 0.09, m + 0.09], [low, head], -0.22) } }
    }
    // the panels under the windows, a little behind the piers; from further off one band a floor
    let ends = [at[0] - h, at[at.len() - 1] + h];
    for j in f.clone() {
        let (y0, y1) = (if j == f.start { low } else { k.z(j - 1) + HEAD }, k.z(j) + SILL);
        if !k.m.mid() { k.quad(s, "SpanF", ends, [y0, y1], SPAN); continue }
        for m in &at {
            let c = [m - h, m + h];
            k.quad(s, if near { "Span" } else { "SpanM" }, c, [y0, y1], SPAN);
            // (the lowest stands on the wall under it)
            if j == f.start { k.strip(s, mat, Some(c), SPAN, 0.0, low, true) }
            if near { k.strip(s, "Sill", Some(c), -DEEP, SPAN, y1, true); if j > f.start && j < 30 { k.strip(s, "Span", Some(c), -DEEP, SPAN, y0, false) } }
        }
    }
    if near { k.m.close_up(|m| for y in f.clone().take(30) { let y = GH + FL * (y - 1) as f64 + (SILL + HEAD) / 2.0 + 0.1; for c in &at { m.quad("Frame", s.at(c - h, 0.04 - DEEP, y - 0.04), s.at(c + h, 0.04 - DEEP, y - 0.04), s.at(c + h, 0.04 - DEEP, y + 0.04), s.at(c - h, 0.04 - DEEP, y + 0.04)) } }) }
    // the piers themselves stand out from the wall
    if piers && k.m.mid() { for p in ribs(b, s, &at, h) { k.pier(s, "Brick", [p - 0.27, p + 0.27], [0.0, 0.24], [z0, top + 0.05], false) } }
}
/// the middles of the piers of a wall: between two bays, and beside the first and last
fn ribs(b: &Bays, s: &Side, at: &[f64], half: f64) -> Vec<f64> {
    if at.is_empty() { return vec![] }
    let p = if s.cut() { 2.0 * half + 1.04 } else { b.at[(s.o[0].abs() > 0.5) as usize] };
    let mut v: Vec<f64> = at.iter().map(|m| m - p / 2.0).collect();
    v.push(at[at.len() - 1] + p / 2.0);
    v.retain(|u| *u > 0.30 && *u < s.l - 0.30);
    v
}
/// Small gold tips on a parapet: one over every pier, a taller one on every corner.
fn tips(k: &mut Kit, b: &Bays, ss: &[Side], z: f64, h: f64) {
    for s in ss {
        let (at, half) = b.on(s, 0.62);
        if k.m.mid() && !s.cut() { let v = ribs(b, s, &at, half); k.row(s, "Gold", &v, -0.30, z, [0.44, h * 0.42, 0.52]) }
        let (p, r) = (s.p(0.12, -0.16), cl(h * 0.20, 0.24, 0.42));
        k.m.bx("Gold", p[0] - r, p[1] - r, z - 0.1, p[0] + r, p[1] + r, z + h * 0.55, "bt");
        let (a, t) = (rect(p[0] - r, p[1] - r, p[0] + r, p[1] + r), rect(p[0] - 0.05, p[1] - 0.05, p[0] + 0.05, p[1] + 0.05));
        k.m.loft("Gold", &a, &t, z + h * 0.55, z + h * 1.25);
    }
}
/// The crown: a tier of dark brick between gold piers, a smaller one all gold, a steep gold roof, a short finial. On a plot
/// longer than wide all of it is longer. A broad low tower has one tier and a low roof.
fn crown(k: &mut Kit, r: [f64; 4], c: f64, ww: f64, n: i32, broad: bool) {
    let z = k.z(n);
    let h = (0.86 * ww).min(z * cl(0.13 + 0.0011 * (n - 18) as f64, 0.13, 0.17));
    let wt = (r[2] - r[0]).min(r[3] - r[1]);
    let (g1, g2) = (grow(r, -cl(wt * 0.13, 1.2, 4.2)), grow(r, -cl(wt * 0.225, 2.0, 7.4)));
    let (h1, h2, h3) = (0.36 * h, 0.20 * h, 0.22 * h);
    let one = |k: &mut Kit, r: [f64; 4], c: f64, y0: f64, y1: f64, all: bool| {
        let ring = oct(r, c);
        let ss = sides(&ring);
        let body = if all { "Gold" } else { brick(k) };
        let (e, y2) = (if all { 0.7 } else { 1.0 } * cl(h * 0.03, 0.28, 0.75), y1 - cl(h * 0.05, 0.35, 1.3));
        for s in &ss {
            k.quad(s, body, s.span(0.0), [y0, y1], 0.0);
            let each = cl(s.l / 4.6, 1.15, 2.6);
            let m = (s.l / each).round().max(1.0) as usize;
            let p = s.l / m as f64;
            let w = e.min(p * 0.22);
            // tall dark openings, and a gold pier on either side of each
            for i in 0..m { let u = p * (i as f64 + 0.5); let g = (p / 2.0 - w - if all { 0.10 } else { 0.14 }).max(0.16); k.quad(s, "Dark", [u - g, u + g], [y0 + 0.9, y2], 0.03) }
            for i in 0..=m { let u = (p * i as f64).clamp(0.0, s.l); let (a, b) = if i == 0 { (s.u0(0.2), w) } else if i == m { (s.l - w, s.u1(0.2)) } else { (u - w, u + w) }; if k.m.mid() { k.bx(s, "Gold", [a, b], [0.0, 0.2], [y0, y1], "kbt") } else { k.quad(s, "Gold", [a, b], [y0, y1], 0.06) } }
        }
        let y = k.ledge(&ss, "Gold", y1 - 0.05, 0.0, &[[0.22, 0.26], [0.30, 0.40]]);
        k.m.poly("Gold", &ring.iter().map(|p| at(*p, y - 0.02)).collect::<Vec<_>>());
        // a tip on every corner
        for s in &ss {
            let (p, r, t) = (s.p(0.1, 0.05), cl(h * 0.016, 0.16, 0.40), cl(h * 0.075, 0.7, 2.4));
            if !k.m.mid() && r < 0.24 { continue }
            k.m.loft("Gold", &rect(p[0] - r, p[1] - r, p[0] + r, p[1] + r), &rect(p[0] - 0.04, p[1] - 0.04, p[0] + 0.04, p[1] + 0.04), y - 0.05, y + t)
        }
        y
    };
    if broad {
        let g = grow(r, -cl(wt * 0.12, 1.7, 5.4));
        let (up, rise) = (cl(0.25 * ww, 4.8, 9.5), cl(0.25 * ww, 4.8, 9.0));
        let c = (c * 0.86).min((g[2] - g[0]).min(g[3] - g[1]) * 0.29);
        let y = one(k, g, c, z, z + up, false);
        cap(k, g, c, y, rise, rise * 1.3);
        return;
    }
    let c1 = (c * 0.86).min((g1[2] - g1[0]).min(g1[3] - g1[1]) * 0.29);
    let y1 = one(k, g1, c1, z, z + h1, false);
    let c2 = (c * 0.72).min((g2[2] - g2[0]).min(g2[3] - g2[1]) * 0.29);
    let y2 = one(k, g2, c2, y1 - 0.05, z + h1 + h2, true);
    cap(k, g2, c2, y2, h3, z + h - y2);
}
/// The gold roof over `r`, up to a ridge as long as the plot is longer than wide, and a short finial on the middle of it.
fn cap(k: &mut Kit, r: [f64; 4], c: f64, y0: f64, rise: f64, high: f64) {
    let half = (r[2] - r[0]).min(r[3] - r[1]) / 2.0;
    let tip = cl(half * 0.16, 0.22, 0.9);
    let (p, q) = (oct(grow(r, -0.25), c * 0.94), oct(grow(r, tip - half), tip * 0.55));
    let y = y0 + rise;
    k.m.loft("GoldR", &p, &q, y0 - 0.03, y);
    if k.m.near() {
        for i in 0..8 { k.beam(at(p[i], y0), at(q[i], y), 0.16, "Gold") }
        // the seams of its sheets
        k.m.close_up(|m| for i in 0..8 {
            let j = (i + 1) % 8;
            let l = (p[j][0] - p[i][0]).hypot(p[j][1] - p[i][1]);
            let n = (l / 1.1).round().max(1.0) as usize;
            for s in 1..n {
                // each runs straight up the slope until it meets the hip
                let (t, d) = (s as f64 / n as f64, 0.05 / l);
                let up = |t: f64, v: f64| { let (a, b) = (lerp2(p[i], q[i], v), lerp2(p[j], q[j], v)); let e = lerp2(p[i], p[j], t); let w = b[0] - a[0]; let h = b[1] - a[1]; let c = ((e[0] - a[0]) * w + (e[1] - a[1]) * h) / (w * w + h * h).max(1e-9); (c, at(lerp2(a, b, c), y0 + rise * v + 0.05)) };
                let mut v = 1.0;
                while v > 0.05 && !(0.0..=1.0).contains(&up(t, v).0) { v -= 0.02 }
                if v > 0.1 { m.quad("Gold", up(t - d, 0.0).1, up(t + d, 0.0).1, up(t + d, v).1, up(t - d, v).1) }
            }
        });
    }
    k.m.poly("Gold", &q.iter().map(|p| at(*p, y)).collect::<Vec<_>>());
    let top = y0 + high;
    let v = |r: f64| ngon(0.0, 0.0, r, k.m.pick(8, 6, 4), 0.5);
    let (a, b, t) = (v(tip * 0.62), v(tip * 0.42), v(0.05));
    k.m.loft("Gold", &a, &b, y - 0.05, y + (top - y) * 0.35);
    k.m.loft("Gold", &b, &t, y + (top - y) * 0.35, top);
}
/// The street level, two floors high: tall arched openings with bronze and glass in polished granite, a gold course on top. In
/// the middle of each street front stands a portal two or three bays wide; a wing (`gate` false) has a door in one of its
/// openings. Returns where the wall over it starts.
fn street(k: &mut Kit, b: &Bays, ring: &[V2], gate: bool) -> f64 {
    let two = k.z(TALL) - 0.30;
    let ss = sides(ring);
    let head = two - 0.55;
    for s in &ss {
        let (at, h) = b.on(s, 0.62);
        if at.is_empty() { k.quad(s, "Granite", s.span(0.0), [0.0, two], 0.0); continue }
        let p = b.at[(s.o[0].abs() > 0.5) as usize];
        let h = (h + 0.22).min(p / 2.0 - 0.32).min(at[0] - 0.45);
        let n = at.len();
        // the bays the portal takes: two of an even number, three of an odd one
        let gone = if gate && s.street() && n >= 4 { n / 2 - 1..n / 2 + 1 + n % 2 } else { 0..0 };
        let way = if s.street() && gone.is_empty() { n / 2 } else { usize::MAX };
        if gone.is_empty() { bays(k, s, s.span(0.0), [two, head], &at, h, way) } else {
            let c = s.l / 2.0;
            let half = (at[gone.end..].first().map_or(4.0, |m| m - h - c) - 0.45).min(3.4);
            bays(k, s, [s.u0(0.0), c - half], [two, head], &at[..gone.start], h, way);
            bays(k, s, [c + half, s.u1(0.0)], [two, head], &at[gone.end..], h, way);
            portal(k, s, c, half, two);
        }
    }
    k.ledge(&ss, "Gold", two, 0.0, &[[0.14, 0.10], [0.26, 0.20], [0.12, 0.10]])
}
/// The arched openings of a stretch of the street level; `way`: the one with a door in it.
fn bays(k: &mut Kit, s: &Side, u: V2, [two, head]: V2, at: &[f64], h: f64, way: usize) {
    let foot = |i: usize| if i == way { 0.0 } else { 0.62 };
    let holes: Vec<Hole> = at.iter().enumerate().map(|(i, m)| Hole { u: [m - h, m + h], z: [foot(i), head], arch: h * 0.42 }).collect();
    let win = Win { panes: Panes::Leaves(2), frame: "Bronze", bar: 0.09, glass: "Lobby", sill: "Granite", over: if s.street() { Over::Ring("GoldD", 0.17) } else { Over::None }, ..WIN };
    k.tall(s, &Tall { mat: "Granite", back: "Bronze", u, z: [0.0, two], w: 0.0, deep: 0.55, low: 0.0, win: &win }, &holes, &[[0.62, GH - 0.55], [GH + 0.30, head]]);
    // (their glass stands a little behind its frame: a return beside it, or the street would look past its edge)
    if k.m.near() { for h in &holes { k.cheeks(s, "Bronze", h.u, [-0.63, -0.55], [h.z[0], h.z[1] - h.arch * 0.5]) } }
    if way < at.len() { k.doorway(s, at[way], (h - 0.06).min(1.6), -0.55, 4.1, 0.30, "Bronze"); if k.m.near() { k.lamps(s, &[at[way] - h - 0.30, at[way] + h + 0.30], 0.0, 2.3) } }
    // the foot of the granite stands out a little
    if k.m.mid() {
        let mut x = if u[0] < 0.01 { s.u0(0.08) } else { u[0] };
        for (i, m) in at.iter().enumerate() { k.bx(s, "Foot", [x, m - h], [0.0, 0.08], [0.0, 0.62], "kb"); if i != way { k.bx(s, "Foot", [m - h, m + h], [-0.3, 0.08], [0.0, 0.62], "kblr") } x = m + h }
        k.bx(s, "Foot", [x, if u[1] > s.l - 0.01 { s.u1(0.08) } else { u[1] }], [0.0, 0.08], [0.0, 0.62], "kb");
    }
}
/// The main entrance: a gold frame 8 m high round a recess of bronze and glass, three pairs of doors under a fluted panel.
fn portal(k: &mut Kit, s: &Side, c: f64, half: f64, two: f64) {
    let (a, b, top, w) = (c - half, c + half, two - 0.42, -1.1);
    let (t, near) = (0.5, k.m.near());
    k.quad(s, "Granite", [a, b], [top - 0.02, two], 0.0);
    // the frame: a broad gold band with a raised edge, on granite blocks; from afar a flat one
    if !k.m.mid() { for (u, z) in [([a, a + t], [0.0, top]), ([b - t, b], [0.0, top]), ([a + t, b - t], [top - t, top])] { k.quad(s, "Gold", u, z, 0.12) } }
    else { for (e, o, z) in [(0.0, 0.26, top), (t * 0.62, 0.12, top - t * 0.62)] {
        let v = if e > 0.0 { t * 0.38 } else { t * 0.62 };
        for u in [[a + e, a + e + v], [b - e - v, b - e]] { k.bx(s, "Gold", u, [0.0, o], [0.9, z], "kb") }
        k.bx(s, "Gold", [a + e, b - e], [0.0, o], [z - v, z], "k");
    } }
    for u in [[a - 0.05, a + t + 0.03], [b - t - 0.03, b + 0.05]] { k.bx(s, "Foot", u, [-0.2, 0.34], [0.0, 0.9], "kb") }
    // the recess
    let (a, b, z) = (a + t, b - t, top - t);
    k.cheeks(s, "Granite", [a, b], [w, 0.0], [0.0, z]);
    k.strip(s, "Bronze", Some([a, b]), w, 0.0, z, false);
    k.quad(s, "Bronze", [a, b], [0.0, z], w);
    let (door, n) = (3.0, 3);
    let one = (b - a) / n as f64;
    let panel = [door + 0.55, door + 1.25];
    if k.m.mid() {
        k.door(s, [a, b], 0.0, door, w + 0.14, "Bronze", "Lobby", 2 * n);
        // glass over the doors, then a fluted gold panel, then tall glass again
        for i in 0..=n { let u = (a + one * i as f64).clamp(a + 0.09, b - 0.09); k.bx(s, "Bronze", [u - 0.09, u + 0.09], [w, w + 0.24], [0.0, z], "kbt") }
        k.bx(s, "GoldD", [a, b], [w, w + 0.20], panel, "klr");
        k.bx(s, "Bronze", [a, b], [w, 0.15], [door, door + 0.30], "k");
    }
    for i in 0..n { let u = a + one * i as f64; for q in if k.m.mid() { [[panel[1] + 0.06, z - 0.1], [door + 0.32, panel[0] - 0.04]] } else { [[panel[1], z - 0.1], [0.2, door]] } { k.pane(s, "Lobby", [u + 0.12, u + one - 0.12], q, w + 0.03, 0.0) } }
    if near {
        k.m.close_up(|m| for i in 0..18 { let u = a + (b - a) * (i as f64 + 0.5) / 18.0; let q = |u: f64, o: f64, z: f64| s.at(u, w + o, z); m.quad("Gold", q(u - 0.07, 0.23, panel[0] + 0.08), q(u + 0.07, 0.23, panel[0] + 0.08), q(u + 0.07, 0.23, panel[1] - 0.08), q(u - 0.07, 0.23, panel[1] - 0.08)) });
        k.lamps(s, &[c - half - 0.32, c + half + 0.32], 0.0, 2.6);
    }
}
